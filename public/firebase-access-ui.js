import { monthlyPayroll, ringgitToSen } from './payroll-calculator.js';
import { configureFirebase, hasUatOwnerRole, isEmailVerified, readCompany, registerEmployeeAccount, sendPasswordReset, sendVerificationEmail, signInUat } from './firebase-access.js';
import {
  acceptEmployeeInvite, activateRegisteredEmployee, advanceTask, cancelEmployeeInvite, countClockedIn, createKpi, createTask, getAttendanceState, getMembership, getShift,
  listEmployeeInvites, listMembers, listRequests, listScheduledShifts, listWorkspace, publishSlip, readAttendance, recordAttendance,
  saveEmployeeInvite, saveEmployeeProfile, saveScheduledShift,
  reviewRequest, submitRequest, updateKpi
} from './uat-data.js';

const ui = id => document.getElementById(id);
const signIn = ui('sign-in');
const verificationButton = ui('send-verification');
const resetButton = ui('reset-password');
const companyPicker = ui('company');
const staffPicker = ui('staff');
const scheduleForm = ui('schedule-form');
const employeeProfile = ui('employee-profile-form');
const loginParams = new URL(location.href).searchParams;
const employeeLogin = loginParams.get('peranan') === 'pekerja';
const inviteCompany = loginParams.get('jemputan');
const validWorkspaceCode = /^[a-z0-9][a-z0-9-]{2,59}$/;
const registerEmployee = ui('register-employee');
const eaForm = ui('ea-draft');
const approvalFilter = ui('approval-filter');
const requestForm = ui('request-form');
const dialog = ui('camera');
const video = ui('camera-video');
const preview = ui('camera-photo');
const clockIn = ui('clock-in');
const clockOut = ui('clock-out');
const notice = message => { ui('notice').textContent = message; };
const malaysiaTime = 'Asia/Kuala_Lumpur';
const time = new Intl.DateTimeFormat('ms-MY', { dateStyle: 'medium', timeStyle: 'short', timeZone: malaysiaTime });
const dateKey = new Intl.DateTimeFormat('sv-SE', { timeZone: malaysiaTime });
const longDate = new Intl.DateTimeFormat('ms-MY', { dateStyle: 'full', timeZone: malaysiaTime });
const clockTime = new Intl.DateTimeFormat('ms-MY', {
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: malaysiaTime
});
const money = new Intl.NumberFormat('ms-MY', { style: 'currency', currency: 'MYR' });
let environment;
let apiKey;
let session;
let pendingVerification;
let memberships;
let isOwner;
let view;
let stream;
let cameraAttempt;
let cameraContext;
let selfie;
let saving = false;

function labelTime(field) {
  return field?.timestampValue ? time.format(new Date(field.timestampValue)) : '—';
}

function node(tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

function card(label, detail) {
  const element = node('div', label);
  element.className = 'card';
  element.append(node('strong', detail));
  return element;
}

function stopCamera() {
  cameraAttempt = undefined;
  stream?.getTracks().forEach(track => track.stop());
  stream = undefined;
  video.srcObject = null;
}

function resetCamera() {
  stopCamera();
  selfie = undefined;
  cameraContext = undefined;
  ui('camera-frame').hidden = true;
  ui('retry-camera').hidden = true;
  video.hidden = true;
  preview.hidden = true;
  preview.removeAttribute('src');
  ui('capture').disabled = true;
  ui('retake').hidden = true;
  ui('confirm-clock').disabled = true;
}

function current(context) {
  return view === context && session === context.session;
}

const managementSections = [
  'management-nav', 'management', 'management-attendance', 'yearly-form',
  'management-payments', 'management-settings'
];

function clearManagementDetails(hasSelection = false) {
  ui('approval-hint').hidden = hasSelection;
  ui('payment-hint').hidden = hasSelection;
  ui('payment-workspace').hidden = !hasSelection;
  ui('yearly-result').hidden = true;
  ui('yearly-year').onchange = null;
  eaForm.hidden = true;
  eaForm.reset();
  ui('ea-preview').close();
  ui('ea-values').replaceChildren();
  scheduleForm.hidden = true;
  scheduleForm.reset();
  ui('management-shifts').replaceChildren();
  ui('schedule-hint').textContent = hasSelection ? 'Memuatkan jadual…' : 'Pilih pekerja untuk mengurus jadual.';
  ui('yearly-totals').replaceChildren();
  ui('yearly-notice').textContent = hasSelection ? 'Memuatkan rekod…' : 'Pilih pekerja untuk melihat ringkasan.';
}

function showYearlySummary(rows) {
  const picker = ui('yearly-year');
  const years = [...new Set(rows.map(({ fields }) => fields.period.stringValue.slice(0, 4)))];
  const previous = picker.value;
  picker.replaceChildren(...years.map(year => new Option(year, year)));
  if (years.includes(previous)) picker.value = previous;
  ui('yearly-result').hidden = !years.length;
  ui('yearly-notice').textContent = years.length ? '' : 'Tiada slip gaji simulasi untuk pekerja ini.';
  picker.onchange = () => {
    eaForm.reset();
    eaForm.hidden = true;
    let gross = 0;
    let deductions = 0;
    let count = 0;
    for (const { fields } of rows) {
      if (fields.period.stringValue.slice(0, 4) !== picker.value) continue;
      gross += Number(fields.grossSen.integerValue);
      deductions += Number(fields.deductionsSen.integerValue);
      count += 1;
    }
    const totals = [
      ['Bilangan slip', String(count)],
      ['Gaji kasar', money.format(gross / 100)],
      ['Jumlah potongan', money.format(deductions / 100)],
      ['Gaji bersih', money.format((gross - deductions) / 100)]
    ];
    eaForm.dataset.gross = String(gross);
    ui('yearly-totals').replaceChildren(...totals.flatMap(([label, amount]) => [node('dt', label), node('dd', amount)]));
  };
  if (years.length) picker.onchange();
}

ui('open-ea').onclick = () => {
  eaForm.hidden = !eaForm.hidden;
  if (!eaForm.hidden) eaForm.elements.pcb.focus();
};

eaForm.onsubmit = event => {
  event.preventDefault();
  const staff = staffPicker.selectedOptions[0]?.textContent;
  if (!staffPicker.value || !view || !['owner', 'hr'].includes(view.role)) return;
  const fields = [
    ['Syarikat', view.companyName],
    ['Pekerja', staff],
    ['Tahun saraan', ui('yearly-year').value],
    ['Gaji kasar daripada slip', money.format(Number(eaForm.dataset.gross) / 100)],
    ['PCB disahkan', money.format(eaForm.elements.pcb.valueAsNumber)],
    ['KWSP bahagian pekerja', money.format(eaForm.elements.epf.valueAsNumber)],
    ['PERKESO bahagian pekerja', money.format(eaForm.elements.socso.valueAsNumber)]
  ];
  ui('ea-values').replaceChildren(...fields.flatMap(([label, value]) => [node('dt', label), node('dd', value)]));
  ui('ea-preview').showModal();
};
ui('ea-print').onclick = () => window.print();
ui('ea-close').onclick = () => ui('ea-preview').close();

async function showSchedule(context, uid) {
  const employee = context.role === 'employee';
  const list = ui(employee ? 'employee-shifts' : 'management-shifts');
  try {
    const rows = await listScheduledShifts(context.company, context.session, uid);
    if (!selected(context, uid)) return;
    context.scheduledShifts = rows;
    list.replaceChildren(...rows.map(row => {
      const fields = row.fields;
      const entry = node('li', [fields.date.stringValue, fields.start.stringValue + '–' + fields.end.stringValue, fields.note.stringValue].filter(Boolean).join(' · '));
      if (!employee) entry.append(workspaceButton('Sunting', () => {
        for (const key of ['date', 'start', 'end', 'note']) scheduleForm.elements[key].value = fields[key].stringValue;
        scheduleForm.elements.start.focus();
      }));
      return entry;
    }));
    if (!rows.length) list.append(node('li', 'Tiada jadual syif.'));
    if (employee) {
      ui('employee-schedule').hidden = false;
      const today = dateKey.format(new Date());
      const schedule = rows.find(({ fields }) => fields.date.stringValue === today)?.fields;
      if (schedule) {
        const label = ui('attendance-schedule');
        label.textContent = 'Syif ' + schedule.start.stringValue + '–' + schedule.end.stringValue + ' MYT';
        label.hidden = false;
      }
    }
    else {
      ui('schedule-hint').textContent = 'Tetapkan waktu syif untuk hari yang sama, mengikut waktu Malaysia.';
      scheduleForm.hidden = false;
    }
  } catch (error) {
    if (!selected(context, uid)) return;
    if (employee) {
      list.replaceChildren(node('li', error.message));
      ui('employee-schedule').hidden = false;
    } else ui('schedule-hint').textContent = error.message;
  }
}

scheduleForm.onsubmit = async event => {
  event.preventDefault();
  const context = view;
  const uid = staffPicker.value;
  if (!uid || !['owner', 'hr'].includes(context?.role)) return;
  const input = Object.fromEntries(new FormData(scheduleForm));
  const previous = context.scheduledShifts?.find(row => row.fields.date.stringValue === input.date);
  const button = scheduleForm.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await saveScheduledShift(context.company, context.session, uid, { ...input, previous });
    if (selected(context, uid)) {
      scheduleForm.reset();
      await showSchedule(context, uid);
    }
  } catch (error) {
    if (selected(context, uid)) ui('schedule-hint').textContent = error.message;
  } finally { button.disabled = false; }
};

async function refresh() {
  if (dialog.open) {
    dialog.close();
    resetCamera();
  }
  const company = companyPicker.value;
  const role = isOwner ? 'owner' : memberships.get(company);
  const context = { company, role, session };
  view = context;
  document.querySelector('main').dataset.role = role;
  ui('heading').textContent = role === 'employee' ? 'Kerja Hari Ini' : 'Pusat Kawalan Majikan';
  ui('manage-workspace').hidden = true;
  ui('payslip').close();
  ui('employee').hidden = true;
  ui('employee-schedule').hidden = true;
  ui('management-schedule').hidden = true;
  for (const id of managementSections) ui(id).hidden = true;
  clearManagementDetails();
  ui('requests').hidden = true;
  ui('approval-filter-label').hidden = true;
  approvalFilter.value = '';
  ui('company-summary').replaceChildren();
  ui('request-list').replaceChildren();
  ui('more-requests').hidden = true;
  clockIn.disabled = true;
  clockOut.disabled = true;
  notice('Memuatkan rekod syarikat.');
  try {
    const record = await readCompany(company, context.session.idToken);
    if (!current(context)) return;
    if (!record.allowed) throw new Error('Akses ditolak oleh Firebase.');
    context.companyName = record.name;
    companyPicker.selectedOptions[0].textContent = record.name;
    ui('company-summary').append(card('Syarikat', record.name));
    ui('environment-label').textContent = environment.production
      ? (company === 'sherwanis-simulasi' ? 'Production · Data simulasi' : 'Production')
      : 'UAT · Data simulasi';
    notice(role === 'employee' ? '' : 'Akses dibenarkan: ' + record.name);
    ui('requests-title').textContent = role === 'employee' ? 'Sejarah permohonan' : 'Kelulusan';
    if (role === 'employee') {
      ui('approval-hint').hidden = true;
      await showEmployee(context);
    }
    if (role === 'owner' || role === 'hr') await showManagement(context);
  } catch (error) {
    if (current(context)) notice(error.message);
  }
}

async function showEmployee(context) {
  const attendance = await readAttendance(context.company, context.session);
  if (!current(context)) return;
  context.state = attendance.state;
  const inShift = context.state?.fields.clockedIn?.booleanValue === true;
  const now = new Date();
  const today = dateKey.format(now);
  const todaysShift = attendance.shifts.find(({ fields }) =>
    [fields.clockInAt, fields.clockOutAt].some(field =>
      field?.timestampValue && dateKey.format(new Date(field.timestampValue)) === today));
  const activeShift = inShift && attendance.shifts.find(row =>
    row.name.split('/').at(-1) === context.state.fields.shiftId?.stringValue);
  const displayShift = (activeShift || todaysShift)?.fields;
  const displayTime = field => {
    if (!field?.timestampValue) return '—';
    const stamp = new Date(field.timestampValue);
    return dateKey.format(stamp) === today ? clockTime.format(stamp) : labelTime(field);
  };
  const date = ui('attendance-date');
  date.dateTime = today;
  date.textContent = longDate.format(now);
  ui('attendance-schedule').hidden = true;
  const status = ui('attendance-status');
  status.dataset.state = inShift ? 'working' : displayShift ? 'complete' : 'pending';
  status.textContent = inShift ? 'Sedang bekerja' : displayShift ? 'Syif selesai' : 'Belum Clock In';
  ui('attendance-in').textContent = displayTime(displayShift?.clockInAt);
  ui('attendance-out').textContent = displayTime(displayShift?.clockOutAt);
  ui('attendance-guide').textContent = 'Ambil selfie dengan kamera depan untuk ' + expectedClockAction(context) + '.';
  clockIn.disabled = inShift;
  clockOut.disabled = !inShift;
  ui('shifts').replaceChildren(...attendance.shifts.map(({ fields }) =>
    node('li', 'Masuk ' + labelTime(fields.clockInAt) + ' · Keluar ' + labelTime(fields.clockOutAt))
  ));
  if (!attendance.shifts.length) ui('shifts').append(node('li', 'Tiada rekod kehadiran.'));
  ui('employee').hidden = false;
  await Promise.all([showRequests(context, context.session.uid), showWorkspace(context, context.session.uid),
    environment.production && showSchedule(context, context.session.uid)]);
}

document.querySelector('.attendance-history-link').onclick = () => {
  ui('attendance-history').open = true;
};

function loadEmployeeProfile() {
  const fields = view?.staffRecords?.get(employeeProfile.elements.existing.value)?.fields;
  const address = employeeProfile.elements.staffEmail;
  address.value = fields?.email?.stringValue ?? '';
  address.disabled = Boolean(fields);
  ui('staff-email-label').hidden = Boolean(fields) && !address.value;
  ui('staff-active-label').hidden = !fields;
  employeeProfile.querySelector('button[type="submit"]').textContent = fields ? 'Simpan pekerja' : 'Daftar pekerja';
  employeeProfile.elements.baseSalary.value = fields?.baseSalarySen ? Number(fields.baseSalarySen.integerValue) / 100 : '';
  employeeProfile.elements.initialPassword.value = '';
  employeeProfile.elements.initialPassword.disabled = Boolean(fields);
  ui('staff-password-label').hidden = Boolean(fields);
  for (const key of ['displayName', 'staffNumber', 'jobTitle', 'department']) {
    employeeProfile.elements[key].value = fields?.[key]?.stringValue ?? '';
  }
  employeeProfile.elements.active.value = fields?.active?.booleanValue === false ? 'no' : 'yes';
}
employeeProfile.elements.existing.onchange = loadEmployeeProfile;

async function showEmployeeInvites(context) {
  const list = ui('employee-invites');
  list.replaceChildren(node('li', 'Memuatkan pekerja…'));
  try {
    const invites = await listEmployeeInvites(context.company, context.session);
    if (!current(context)) return;
    context.employeeInvites = new Map(invites.map(record => [record.name.split('/').at(-1), record]));
    list.replaceChildren();
    const linkedEmails = new Set([...context.staffRecords.values()].map(record =>
      (record.fields.email?.stringValue ?? record.fields.displayName?.stringValue)?.toLowerCase()));
    const pending = [...context.employeeInvites].filter(([email]) => !linkedEmails.has(email));
    if (!pending.length) list.append(node('li', 'Tiada pekerja menunggu pengesahan.'));
    for (const [email, invite] of pending) {
      const row = node('li', invite.fields.displayName.stringValue + ' · ' + email + ' · Menunggu pengesahan');
      row.append(workspaceButton('Batalkan pendaftaran', async button => {
        button.disabled = true;
        try {
          await cancelEmployeeInvite(context.company, context.session, email, invite);
          if (current(context)) await showEmployeeInvites(context);
        } catch (error) {
          if (current(context)) ui('employee-profile-status').textContent = error.message;
        } finally { button.disabled = false; }
      }));
      list.append(row);
    }
  } catch (error) {
    if (current(context)) list.replaceChildren(node('li', error.message));
  }
}

employeeProfile.onsubmit = async event => {
  event.preventDefault();
  const context = view;
  if (!environment.production || !['owner', 'hr'].includes(context?.role)) return;
  const input = Object.fromEntries(new FormData(employeeProfile));
  const profile = Object.fromEntries(['displayName', 'staffNumber', 'jobTitle', 'department'].map(key => [key, input[key].trim()]));
  const status = ui('employee-profile-status');
  if (!profile.displayName) {
    status.textContent = 'Masukkan nama penuh pekerja.';
    return;
  }
  const action = employeeProfile.querySelector('button[type="submit"]');
  action.disabled = true;
  try {
    profile.baseSalarySen = ringgitToSen(input.baseSalary);
    employeeProfile.elements.initialPassword.value = '';
    if (input.existing) {
      await saveEmployeeProfile(context.company, context.session, input.existing,
        { ...profile, active: input.active === 'yes' }, context.staffRecords.get(input.existing));
      if (!current(context)) return;
      await refresh();
      if (session === context.session && view?.company === context.company) status.textContent = 'Rekod pekerja disimpan.';
    } else {
      const email = input.staffEmail.trim().toLowerCase();
      if ([...context.staffRecords.values()].some(record => (record.fields.email?.stringValue ?? record.fields.displayName?.stringValue)?.toLowerCase() === email)) {
        throw new Error('E-mel ini sudah dipautkan. Pilih rekod pekerja sedia ada untuk menetapkan gaji.');
      }
      await saveEmployeeInvite(context.company, context.session, email, profile, context.employeeInvites?.get(email));
      if (!current(context)) return;
      employeeProfile.reset();
      loadEmployeeProfile();
      status.textContent = 'Pekerja didaftarkan. Pekerja boleh buka Log Masuk dengan kod ruang kerja ' + context.company + '.';
      if (input.initialPassword) {
        try {
          const account = await registerEmployeeAccount(apiKey, email, input.initialPassword);
          await activateRegisteredEmployee(context.company, context.session, account.uid, email, profile);
          if (!current(context)) return;
          await refresh();
          if (session === context.session && view?.company === context.company) {
            status.textContent = 'Akaun pekerja aktif. Pekerja boleh log masuk dengan e-mel dan kata laluan melalui Log masuk pekerja.';
          }
          return;
        } catch (error) {
          if (current(context)) status.textContent = error.code === 'EMAIL_EXISTS'
            ? 'Alamat ini mempunyai akaun sedia ada. Pautkan melalui aliran pengesahan akaun sedia ada.'
            : 'Rekod pendaftaran disimpan, tetapi akses belum diaktifkan. Semak status sebelum mencuba lagi.';
        }
      }
      if (current(context)) await showEmployeeInvites(context);
    }
  } catch (error) {
    if (current(context)) status.textContent = error.message;
  } finally { action.disabled = false; }
};

async function showManagement(context) {
  const [count, members] = await Promise.all([
    countClockedIn(context.company, context.session),
    listMembers(context.company, context.session)
  ]);
  if (!current(context)) return;
  ui('company-summary').append(card('Pekerja sedang Clock In', count));
  context.staffRecords = new Map(members.filter(record => record.fields?.role?.stringValue === 'employee')
    .map(record => [record.name.split('/').at(-1), record]));
  const staff = [...context.staffRecords.values()].filter(record => record.fields.active?.booleanValue);
  employeeProfile.elements.existing.replaceChildren(new Option('Pekerja baharu', ''));
  for (const [uid, record] of context.staffRecords) {
    const fields = record.fields;
    const label = fields.displayName?.stringValue || uid;
    employeeProfile.elements.existing.append(new Option(label + (fields.active?.booleanValue ? '' : ' · Tidak aktif'), uid));
  }
  loadEmployeeProfile();
  ui('employee-profile-status').textContent = '';
  ui('employee-directory').hidden = !environment.production;
  ui('company-summary').append(card('Pekerja aktif', staff.length));
  staffPicker.replaceChildren(new Option('Pilih pekerja', ''));
  for (const record of staff) {
    const uid = record.name.split('/').at(-1);
    staffPicker.append(new Option(record.fields.displayName?.stringValue || uid, uid));
  }
  ui('staff-attendance').textContent = staff.length ? 'Pilih pekerja untuk melihat sesi terkini.' : 'Tiada ahli dengan peranan pekerja.';
  for (const id of managementSections) ui(id).hidden = false;
  ui('requests').hidden = false;
  ui('management-schedule').hidden = !environment.production;
  ui('schedule-link').hidden = !environment.production;
  ui('settings-schedule').hidden = !environment.production;
  ui('approval-filter-label').hidden = false;
  ui('settings-company').textContent = context.companyName;
  ui('settings-company-code').textContent = context.company;
  ui('settings-role').textContent = context.role === 'owner' ? 'Majikan' : 'HR';
  ui('settings-subscription').hidden = !environment.production || context.role !== 'owner';
  ui('settings-subscription-note').hidden = !ui('settings-subscription').hidden;
  if (environment.production) await showEmployeeInvites(context);
}

function highlightManagementLink() {
  const links = ui('management-nav').querySelectorAll('a');
  const active = [...links].find(link => link.hash === location.hash) ?? links[0];
  for (const link of links) {
    if (link === active) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}
window.addEventListener('hashchange', highlightManagementLink);
highlightManagementLink();

async function showRequests(context, uid, after) {
  const operation = {};
  context.requestOperation = operation;
  const list = ui('request-list');
  const more = ui('more-requests');
  more.hidden = true;
  if (!after) list.replaceChildren();
  const records = await listRequests(context.company, context.session, uid, after);
  if (!current(context) || operation !== context.requestOperation) return;
  ui('requests').hidden = false;
  if (!records.length && !after) list.append(node('li', 'Tiada permohonan.'));
  for (const record of records) {
    const fields = record.fields;
    const kinds = { cuti: 'Cuti', ot: 'OT ' + fields.minutes?.integerValue + ' minit', tuntutan: 'Tuntutan ' + money.format(Number(fields.amountSen.integerValue) / 100) };
    const kind = kinds[fields.kind.stringValue];
    const dates = fields.date.stringValue === fields.endDate.stringValue ? fields.date.stringValue : fields.date.stringValue + ' hingga ' + fields.endDate.stringValue;
    const item = node('li', [kind, dates, fields.detail.stringValue, fields.status.stringValue].join(' · '));
    item.dataset.kind = fields.kind.stringValue;
    if (context.role !== 'employee' && fields.status.stringValue === 'Menunggu') {
      const actions = node('div', '');
      for (const [decision, label] of [['Diluluskan', 'Luluskan'], ['Ditolak', 'Tolak']]) {
        const button = node('button', label);
        button.addEventListener('click', async () => {
          for (const action of actions.children) action.disabled = true;
          try {
            await reviewRequest(context.session, record, decision);
            if (current(context) && staffPicker.value === uid) await showRequests(context, uid);
          } catch (error) {
            if (current(context)) notice(error.message);
            for (const action of actions.children) action.disabled = false;
          }
        });
        actions.append(button);
      }
      item.append(actions);
    }
    list.append(item);
  }
  more.hidden = records.length < 30;
  if (context.role !== 'employee') applyApprovalFilter();
  more.onclick = () => showRequests(context, uid, records.at(-1)).catch(error => {
    if (current(context)) notice(error.message);
  });
}

function applyApprovalFilter() {
  const list = ui('request-list');
  list.querySelector('[data-filter-empty]')?.remove();
  const kind = approvalFilter.value;
  const rows = [...list.querySelectorAll('[data-kind]')];
  for (const row of rows) row.hidden = Boolean(kind && row.dataset.kind !== kind);
  if (kind && rows.length && rows.every(row => row.hidden)) {
    const item = node('li', 'Tiada padanan dalam rekod yang dipaparkan.');
    item.dataset.filterEmpty = '';
    list.append(item);
  }
}

approvalFilter.onchange = applyApprovalFilter;
for (const link of document.querySelectorAll('[data-approval-filter]')) {
  link.onclick = () => {
    approvalFilter.value = link.dataset.approvalFilter;
    applyApprovalFilter();
  };
}

staffPicker.addEventListener('change', async () => {
  const context = view;
  const uid = staffPicker.value;
  const panel = ui('staff-attendance');
  ui('request-list').replaceChildren();
  ui('more-requests').hidden = true;
  clearManagementDetails(Boolean(uid));
  context.requestOperation = null;
  ui('manage-workspace').hidden = true;
  ui('payslip').close();
  for (const id of ['task-form', 'kpi-form', 'slip-form']) ui(id).reset();
  ui('statutory-payroll').hidden = !environment.production;
  ui('payroll-calculation').textContent = '';
  const base = context.staffRecords?.get(uid)?.fields.baseSalarySen;
  if (base && Number(base.integerValue) > 0) ui('slip-form').elements.gross.value = Number(base.integerValue) / 100;
  if (!uid) {
    panel.textContent = 'Pilih pekerja untuk melihat sesi terkini.';
    return;
  }
  panel.textContent = 'Memuatkan kehadiran.';
  try {
    await Promise.all([
      showRequests(context, uid),
      showWorkspace(context, uid),
      environment.production && showSchedule(context, uid),
      (async () => {
        const state = (await getAttendanceState(context.company, context.session, uid))?.fields;
        const shift = state ? await getShift(context.company, context.session, uid, state.shiftId.stringValue) : null;
        if (current(context) && staffPicker.value === uid) {
          panel.textContent = shift ? 'Clock In ' + labelTime(shift.fields.clockInAt) + ' · Clock Out ' + labelTime(shift.fields.clockOutAt) : 'Tiada sesi ditemui.';
        }
      })()
    ]);
  } catch (error) {
    if (current(context) && staffPicker.value === uid) notice(error.message);
  }
});

function expectedClockAction(context) {
  return context.state?.fields.clockedIn?.booleanValue ? 'Clock Out' : 'Clock In';
}

const cameraErrors = {
  NotAllowedError: 'Akses kamera ditolak. Benarkan kamera untuk laman ini dalam tetapan pelayar, kemudian cuba semula.',
  NotFoundError: 'Tiada kamera dikesan. Buka aplikasi pada telefon atau peranti yang mempunyai kamera.',
  NotReadableError: 'Kamera sedang digunakan atau tidak tersedia. Tutup aplikasi kamera lain dan cuba semula.',
  SecurityError: 'Pelayar menyekat kamera. Buka laman melalui Chrome atau Safari dan semak kebenaran kamera.'
};

async function openCamera(action) {
  const context = view;
  if (saving || context?.role !== 'employee' || action !== expectedClockAction(context)) return;
  resetCamera();
  cameraContext = context;
  const attempt = {};
  cameraAttempt = attempt;
  ui('camera-title').textContent = action + ' dengan selfie';
  ui('camera-status').textContent = 'Benarkan akses kamera depan untuk mengambil selfie.';
  dialog.dataset.action = action;
  if (!dialog.open) dialog.showModal();
  try {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new DOMException('Camera unavailable', 'SecurityError');
    }
    const feed = await navigator.mediaDevices.getUserMedia({
      audio: false, video: { facingMode: { ideal: 'user' }, width: { ideal: 640 } }
    });
    if (cameraAttempt !== attempt || !dialog.open || !current(context)) {
      feed.getTracks().forEach(track => track.stop());
      return;
    }
    stream = feed;
    video.srcObject = feed;
    ui('camera-frame').hidden = false;
    video.hidden = false;
    await video.play();
    if (cameraAttempt !== attempt || !dialog.open) return;
    ui('capture').disabled = false;
    ui('camera-status').textContent = 'Pastikan wajah jelas dan pencahayaan mencukupi. Kemudian tekan Ambil selfie.';
  } catch (error) {
    if (cameraAttempt !== attempt || !dialog.open) return;
    resetCamera();
    ui('camera-status').textContent = cameraErrors[error.name] ?? 'Kamera tidak dapat dibuka. Cuba lagi.';
    ui('retry-camera').hidden = false;
  }
}

clockIn.onclick = () => openCamera('Clock In');
clockOut.onclick = () => openCamera('Clock Out');
for (const id of ['retry-camera', 'retake']) ui(id).onclick = () => openCamera(dialog.dataset.action);
ui('cancel-clock').onclick = () => dialog.close();
dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
dialog.addEventListener('close', () => { if (!dialog.open) resetCamera(); });
window.addEventListener('pagehide', () => { dialog.close(); resetCamera(); });

ui('capture').onclick = () => {
  if (!video.videoWidth || !video.videoHeight) {
    ui('camera-status').textContent = 'Kamera belum sedia. Tunggu sebentar dan tekan Ambil selfie sekali lagi.';
    return;
  }
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 480 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    let jpeg = canvas.toDataURL('image/jpeg', 0.72);
    if (jpeg.length > 120022) jpeg = canvas.toDataURL('image/jpeg', 0.45);
    const [mime, bytes] = jpeg.split(',');
    if (mime !== 'data:image/jpeg;base64' || !bytes || atob(bytes).length < 512 || atob(bytes).length > 90000) {
      ui('camera-status').textContent = 'Selfie tidak memenuhi saiz yang diperlukan. Cuba ambil semula dengan pencahayaan yang lebih baik.';
      return;
    }
    selfie = bytes;
    preview.src = jpeg;
    preview.hidden = false;
    video.hidden = true;
    stopCamera();
    ui('capture').disabled = true;
    ui('confirm-clock').disabled = false;
    ui('retake').hidden = false;
    ui('camera-status').textContent = 'Semak selfie sebelum menyimpan rekod kehadiran.';
  } catch {
    ui('camera-status').textContent = 'Selfie gagal diproses. Cuba ambil sekali lagi.';
  }
};

ui('confirm-clock').onclick = async () => {
  const context = cameraContext;
  if (saving || !selfie || !context || !current(context) || context.role !== 'employee') return;
  if (dialog.dataset.action !== expectedClockAction(context)) return;
  saving = true;
  ui('confirm-clock').disabled = true;
  ui('cancel-clock').disabled = true;
  ui('retake').disabled = true;
  ui('camera-status').textContent = 'Menyimpan ke Firebase.';
  try {
    await recordAttendance(context.company, context.session, context.state, selfie);
    dialog.close();
    if (current(context)) {
      await refresh();
      notice('Rekod kehadiran disimpan di Firebase.');
    }
  } catch (error) {
    if (dialog.open && current(context)) {
      ui('camera-status').textContent = error.message;
      ui('confirm-clock').disabled = false;
    }
  } finally {
    saving = false;
    ui('cancel-clock').disabled = false;
    ui('retake').disabled = false;
  }
};

function updateRequestFields() {
  const kind = requestForm.elements.kind.value;
  for (const [container, field, show] of [
    ['end-date', 'endDate', kind === 'cuti'],
    ['amount', 'amount', kind === 'tuntutan'],
    ['minutes', 'minutes', kind === 'ot']
  ]) {
    ui(container).hidden = !show;
    requestForm.elements[field].disabled = !show;
    requestForm.elements[field].required = show;
  }
}

requestForm.elements.kind.onchange = updateRequestFields;
document.querySelectorAll('[data-request]').forEach(link => {
  link.onclick = () => {
    requestForm.elements.kind.value = link.dataset.request;
    updateRequestFields();
  };
});
requestForm.onsubmit = async event => {
  event.preventDefault();
  const context = view;
  const { kind, detail, date, endDate, amount, minutes } = Object.fromEntries(new FormData(requestForm));
  if (!detail.trim() || (kind === 'cuti' && endDate < date)) {
    notice('Masukkan butiran dan pastikan tarikh akhir pada atau selepas tarikh mula.');
    return;
  }
  const button = requestForm.querySelector('button');
  button.disabled = true;
  try {
    await submitRequest(context.company, context.session, {
      kind, detail: detail.trim(), date, endDate: endDate || date, amountSen: amount ? Math.round(Number(amount) * 100) : 0, minutes: Number(minutes)
    });
    if (current(context)) {
      requestForm.reset();
      updateRequestFields();
      notice('Permohonan disimpan di Firebase.');
      await showRequests(context, context.session.uid);
    }
  } catch (error) {
    if (current(context)) notice(error.message);
  } finally {
    button.disabled = false;
  }
};

try {
  const response = await fetch('/firebase-uat-config.json', { cache: 'no-store' });
  if (!response.ok) throw new Error();
  const config = await response.json();
  ({ apiKey } = config);
  if (typeof apiKey !== 'string' || !apiKey) throw new Error();
  environment = configureFirebase(config.projectId);
  if (environment.production) {
    ui('environment-label').textContent = 'Production';
    ui('platform-admin-link').hidden = employeeLogin;
    ui('workspace-code-label').hidden = employeeLogin;
    ui('employee-login-link').hidden = employeeLogin;
    ui('employer-login-link').hidden = !employeeLogin;
    document.title = 'Dashboard Production | DMR HR & Payroll';
    ui('heading').textContent = employeeLogin ? 'Log masuk pekerja' : 'Log masuk DMR HR Production';
    if (validWorkspaceCode.test(inviteCompany ?? '')) {
      signIn.elements.workspaceCode.value = inviteCompany;
      signIn.elements.workspaceCode.readOnly = true;
    } else {
      const requestedWorkspace = (loginParams.get('ruang-kerja') ?? '').trim().toLowerCase();
      if (validWorkspaceCode.test(requestedWorkspace)) signIn.elements.workspaceCode.value = requestedWorkspace;
    }
    registerEmployee.hidden = employeeLogin;
  }
  signIn.querySelector('button[type=submit]').disabled = false;
  resetButton.disabled = false;
  notice('');
} catch {
  notice('Konfigurasi Firebase belum tersedia.');
}

function openWorkspace(account, roles, companyIds, owner, workspaceCode) {
  memberships = roles;
  isOwner = owner;
  session = account;
  companyPicker.replaceChildren(...companyIds.map(id => new Option(environment.companies[id] ?? id, id)));
  if (workspaceCode && roles.has(workspaceCode)) companyPicker.value = workspaceCode;
  signIn.hidden = true;
  ui('employee-login-link').hidden = true;
  ui('employer-login-link').hidden = true;
  ui('company-access').hidden = false;
}

signIn.onsubmit = async event => {
  event.preventDefault();
  const button = signIn.querySelector('button[type=submit]');
  button.disabled = true;
  pendingVerification = undefined;
  verificationButton.hidden = true;
  const { email, password, workspaceCode: rawWorkspace } = Object.fromEntries(new FormData(signIn));
  const workspaceCode = rawWorkspace.trim().toLowerCase();
  notice('Menyemak log masuk…');
  signIn.elements.password.value = '';
  registerEmployee.disabled = true;
  try {
    if (environment.production && workspaceCode && !validWorkspaceCode.test(workspaceCode)) {
      throw new Error('Semak kod ruang kerja. Gunakan huruf, angka dan tanda sempang, seperti sherwanis-simulasi.');
    }
    if (event.submitter === registerEmployee) {
      if (!environment.production || registerEmployee.hidden) return;
      if (!workspaceCode) throw new Error('Masukkan kod ruang kerja daripada majikan.');
      if (password.length < 8) throw new Error('Gunakan kata laluan sekurang-kurangnya 8 aksara.');
      const account = await registerEmployeeAccount(apiKey, email.trim(), password);
      pendingVerification = account;
      verificationButton.hidden = false;
      verificationButton.disabled = false;
      await sendVerificationEmail(apiKey, account);
      notice('Akaun dicipta. Buka pautan pengesahan dalam e-mel, kemudian kembali ke halaman ini untuk log masuk.');
      return;
    }
    const account = await signInUat(apiKey, email.trim(), password);
    const { companies, production } = environment;
    const ids = [...new Set([...Object.keys(companies), ...(production && workspaceCode ? [workspaceCode] : [])])];
    const employeeRoles = employeeLogin && production
      ? new Map(await Promise.all(ids.map(async company => [company, await getMembership(company, account)])))
      : null;
    if (employeeRoles) {
      for (const [company, role] of employeeRoles) {
        if (role !== 'employee') employeeRoles.delete(company);
      }
      if (!employeeRoles.size) throw new Error('Akaun pekerja belum dipautkan kepada syarikat. Hubungi HR untuk mengaktifkan akses.');
    } else if (!(await isEmailVerified(apiKey, account))) {
      pendingVerification = account;
      verificationButton.disabled = false;
      verificationButton.hidden = false;
      notice('Sahkan emel akaun sebelum membuka dashboard.');
      return;
    }
    if (employeeRoles) {
      if (workspaceCode && !employeeRoles.has(workspaceCode)) {
        throw new Error('Akaun pekerja tiada akses kepada syarikat pada pautan ini. Hubungi HR.');
      }
      openWorkspace(account, employeeRoles, [...employeeRoles.keys()], false, workspaceCode);
      await refresh();
      return;
    }
    const [owner, ...roles] = await Promise.all([
      production ? false : hasUatOwnerRole(account.uid, account.idToken),
      ...ids.map(company => getMembership(company, account))
    ]);
    memberships = new Map(ids.map((id, index) => [id, roles[index]])
      .filter(([, role]) => ['owner', 'hr', 'employee'].includes(role)));
    if (production && workspaceCode && !memberships.has(workspaceCode)) {
      if (await acceptEmployeeInvite(workspaceCode, account, email)) memberships.set(workspaceCode, 'employee');
    }
    if (production && workspaceCode && !memberships.has(workspaceCode)) {
      throw new Error('Akses kepada kod ruang kerja ini belum diberikan atau langganan belum aktif.');
    }
    if (!owner && !memberships.size) throw new Error('Akaun ini belum diberi peranan syarikat.');
    openWorkspace(account, memberships, owner ? ids : [...memberships.keys()], owner, workspaceCode);
    await refresh();
  } catch (error) {
    notice(error.message);
  } finally {
    button.disabled = false;
    registerEmployee.disabled = false;
  }
};

resetButton.onclick = async () => {
  const address = signIn.elements.email;
  if (!address.reportValidity()) return;
  resetButton.disabled = true;
  try {
    await sendPasswordReset(apiKey, address.value.trim());
    notice('Jika akaun berdaftar, pautan tetapan semula dihantar ke emel anda.');
  } catch (error) {
    notice(error.message);
  } finally {
    resetButton.disabled = false;
  }
};

verificationButton.onclick = async () => {
  const account = pendingVerification;
  if (!account) return;
  verificationButton.disabled = true;
  try {
    await sendVerificationEmail(apiKey, account);
    if (pendingVerification !== account) return;
    pendingVerification = undefined;
    verificationButton.hidden = true;
    notice('Emel pengesahan telah dihantar. Buka pautan dalam emel, kemudian log masuk semula.');
  } catch (error) {
    if (pendingVerification !== account) return;
    notice(error.message);
    verificationButton.disabled = false;
  }
};

companyPicker.onchange = refresh;
ui('refresh').onclick = refresh;
ui('sign-out').onclick = () => {
  dialog.close();
  resetCamera();
  session = undefined;
  view = undefined;
  ui('company-access').hidden = true;
  ui('company-summary').replaceChildren();
  ui('request-list').replaceChildren();
  ui('shifts').replaceChildren();
  staffPicker.replaceChildren();
  clearManagementDetails();
  requestForm.reset();
  updateRequestFields();
  ui('heading').textContent = environment.production ? (employeeLogin ? 'Log masuk pekerja' : 'Log masuk DMR HR Production') : 'Dashboard Firebase';
  ui('employee-login-link').hidden = !environment.production || employeeLogin;
  ui('employer-login-link').hidden = !environment.production || !employeeLogin;
  ui('environment-label').textContent = environment.production ? 'Production' : 'UAT · Data simulasi';
  delete document.querySelector('main').dataset.role;
  ui('payslip').close();
  ui('payslip-detail').replaceChildren();
  for (const prefix of ['', 'admin-']) {
    for (const module of ['task', 'kpi', 'slip']) ui(prefix + module + '-list').replaceChildren();
  }
  signIn.hidden = false;
  signIn.elements.email.focus();
  notice('Log keluar.');
};

function selected(context, uid) {
  return current(context) && (context.role === 'employee' || staffPicker.value === uid);
}

function renderSlip(context, fields, uid) {
  const gross = Number(fields.grossSen.integerValue);
  const deductions = Number(fields.deductionsSen.integerValue);
  const rows = [
    ['Syarikat', context.companyName],
    ...(context.role === 'employee' ? [] : [['Pekerja', staffPicker.selectedOptions[0].textContent]]),
    ['Tempoh gaji', fields.period.stringValue],
    ['Gaji kasar', money.format(gross / 100)],
    ...Object.entries({
      epfEmployeeSen: 'KWSP pekerja', epfEmployerSen: 'KWSP majikan', sipEmployeeSen: 'SIP pekerja',
      sipEmployerSen: 'SIP majikan', advanceSen: 'Potongan pendahuluan', otherSen: 'Potongan lain'
    }).flatMap(([key, label]) => fields[key] ? [[label, money.format(Number(fields[key].integerValue) / 100)]] : []),
    ['Jumlah potongan', money.format(deductions / 100)],
    ['Gaji bersih', money.format((gross - deductions) / 100)]
  ];
  if (!selected(context, uid)) return;
  ui('payslip-detail').replaceChildren(...rows.flatMap(([label, content]) => [node('dt', label), node('dd', content)]));
  ui('payslip').showModal();
}

ui('close-slip').onclick = () => ui('payslip').close();
ui('print-slip').onclick = () => window.print();

async function workspaceAction(context, uid, button, action, success) {
  if (!selected(context, uid)) return;
  button.disabled = true;
  try {
    await action();
    if (!selected(context, uid)) return;
    notice(success);
    await showWorkspace(context, uid);
  } catch (error) {
    if (selected(context, uid)) notice(error.message);
  } finally {
    button.disabled = false;
  }
}

function workspaceButton(label, action) {
  const button = node('button', label);
  button.type = 'button';
  button.onclick = () => action(button);
  return button;
}

function recordAction(label, fieldLabel, input, action) {
  const form = document.createElement('form');
  const labelNode = node('label', fieldLabel);
  const button = node('button', label);
  labelNode.append(input);
  input.required = true;
  form.append(labelNode, button);
  form.onsubmit = event => {
    event.preventDefault();
    action(button, input.value);
  };
  return form;
}

async function showWorkspace(context, uid) {
  const names = ['task', 'kpi', 'slip'];
  const worker = context.role === 'employee';
  const operation = {};
  context.workspaceOperation = operation;
  const lists = names.map(name => ui((worker ? '' : 'admin-') + name + '-list'));
  for (const list of lists) list.replaceChildren(node('li', 'Memuatkan rekod…'));
  if (!worker) ui('manage-workspace').hidden = false;
  await Promise.all(names.map(async (name, index) => {
    const list = lists[index];
    try {
      const rows = await listWorkspace(context.company, context.session, uid, name + 's', {
        includeHistory: !worker && name === 'slip'
      });
      if (!selected(context, uid) || operation !== context.workspaceOperation) return;
      list.replaceChildren(...rows.slice(0, 30).map(record => workspaceRow(context, uid, name, record)));
      if (!rows.length) list.append(node('li', 'Tiada rekod lagi.'));
      if (!worker && name === 'slip') showYearlySummary(rows);
    } catch (error) {
      if (selected(context, uid) && operation === context.workspaceOperation) {
        list.replaceChildren(node('li', error.message));
        if (!worker && name === 'slip') ui('yearly-notice').textContent = error.message;
      }
    }
  }));
}

function workspaceRow(context, uid, name, record) {
  const fields = record.fields;
  const worker = context.role === 'employee';
  const item = node('li', '');
  const run = (button, action, message) => workspaceAction(context, uid, button, action, message);
  if (name === 'task') {
    const status = fields.status.stringValue;
    item.append(node('strong', fields.title.stringValue), node('p', fields.date.stringValue + ' · ' + status));
    if (fields.evidence) item.append(node('p', fields.evidence.stringValue));
    if (worker && status === 'Baharu') {
      item.append(workspaceButton('Sahkan terima', button => run(button,
        () => advanceTask(context.session, record), 'Arahan kerja diterima.')));
    }
    if (worker && status === 'Diterima') {
      const input = document.createElement('textarea');
      input.maxLength = 200;
      item.append(recordAction('Hantar bukti siap', 'Catatan hasil kerja', input, (button, evidence) => {
        if (!evidence.trim()) return notice('Masukkan catatan hasil kerja.');
        return run(button, () => advanceTask(context.session, record, evidence.trim()), 'Hasil kerja disimpan.');
      }));
    }
  } else if (name === 'kpi') {
    const actual = Number(fields.actual.integerValue);
    const target = Number(fields.target.integerValue);
    item.append(node('strong', fields.title.stringValue),
      node('p', fields.period.stringValue + ' · ' + actual + ' / ' + target + ' (' + Math.round(actual / target * 100) + '%)'));
    if (!worker) {
      const input = document.createElement('input');
      Object.assign(input, { type: 'number', min: '0', max: '1000000', value: String(actual) });
      item.append(recordAction('Kemas kini pencapaian', 'Pencapaian', input, (button, next) => run(button,
        () => updateKpi(context.session, record, Number(next)), 'Pencapaian dikemas kini.')));
    }
  } else {
    item.append(workspaceButton('Buka slip ' + fields.period.stringValue,
      () => renderSlip(context, fields, uid)));
  }
  return item;
}

function preparePayroll(data) {
  const grossSen = ringgitToSen(data.gross);
  const deductionsSen = ringgitToSen(data.deductions);
  const advanceSen = ringgitToSen(data.advance ?? '');
  if (!data.standard) {
    if (data.epfWage || data.sipWage) throw new Error('Sahkan kategori caruman untuk pengiraan automatik, atau masukkan jumlah yang disemak sebagai potongan lain.');
    if (deductionsSen + advanceSen > grossSen) throw new Error('Potongan melebihi gaji kasar.');
    return { period: data.period, grossSen, deductionsSen: deductionsSen + advanceSen,
      ...(advanceSen ? { advanceSen, otherSen: deductionsSen } : {}) };
  }
  return monthlyPayroll({
    period: data.period, grossSen, epfWageSen: data.epfWage ? ringgitToSen(data.epfWage) : grossSen,
    sipWageSen: data.sipWage ? ringgitToSen(data.sipWage) : grossSen, advanceSen, otherSen: deductionsSen
  });
}

const payrollForm = ui('slip-form');
payrollForm.addEventListener('input', () => { ui('payroll-calculation').textContent = ''; });
ui('calculate-slip').onclick = () => {
  if (!payrollForm.reportValidity()) return;
  const output = ui('payroll-calculation');
  try {
    const result = preparePayroll(Object.fromEntries(new FormData(payrollForm)));
    const amount = sen => money.format(sen / 100);
    const items = result.epfEmployeeSen === undefined ? [] : [
      'KWSP pekerja ' + amount(result.epfEmployeeSen), 'KWSP majikan ' + amount(result.epfEmployerSen),
      'SIP pekerja ' + amount(result.sipEmployeeSen), 'SIP majikan ' + amount(result.sipEmployerSen)
    ];
    if (result.advanceSen) items.push('Pendahuluan ' + amount(result.advanceSen));
    output.textContent = [...items, 'Gaji bersih ' + amount(result.grossSen - result.deductionsSen)].join(' · ');
  } catch (error) { output.textContent = error.message; }
};

for (const [id, submit] of Object.entries({
  'task-form': (context, uid, data) =>
    createTask(context.company, context.session, uid, { title: data.title.trim(), date: data.date }),
  'kpi-form': (context, uid, data) =>
    createKpi(context.company, context.session, uid, {
      title: data.title.trim(), period: data.period, target: Number(data.target), actual: Number(data.actual)
    }),
  'slip-form': (context, uid, data) =>
    publishSlip(context.company, context.session, uid, preparePayroll(data))
})) {
  const form = ui(id);
  form.onsubmit = event => {
    event.preventDefault();
    const context = view;
    const uid = staffPicker.value;
    if (!uid || !['owner', 'hr'].includes(context?.role)) return;
    const data = Object.fromEntries(new FormData(form));
    if (data.title !== undefined && !data.title.trim()) return notice('Isi butiran rekod.');
    if (id === 'slip-form' && Number(data.deductions) > Number(data.gross)) return notice('Potongan melebihi gaji kasar.');
    return workspaceAction(context, uid, form.querySelector('button'), async () => {
      await submit(context, uid, data);
      if (selected(context, uid)) {
        form.reset();
        if (id === 'slip-form') ui('payroll-calculation').textContent = '';
      }
    }, 'Rekod disimpan di Firebase.');
  };
}
