import { hasUatOwnerRole, readCompany, signInUat } from './firebase-access.js';
import {
  countClockedIn, getAttendanceState, getMembership, getShift, listMembers, listRequests,
  readAttendance, recordAttendance, reviewRequest, submitRequest
} from './uat-data.js';

const ui = id => document.getElementById(id);
const signIn = ui('sign-in');
const companyPicker = ui('company');
const staffPicker = ui('staff');
const requestForm = ui('request-form');
const dialog = ui('camera');
const video = ui('camera-video');
const preview = ui('camera-photo');
const clockIn = ui('clock-in');
const clockOut = ui('clock-out');
const notice = message => { ui('notice').textContent = message; };
const time = new Intl.DateTimeFormat('ms-MY', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kuala_Lumpur' });
const money = new Intl.NumberFormat('ms-MY', { style: 'currency', currency: 'MYR' });
const companies = { 'meridian-uat': 'Meridian Niaga UAT', 'nusa-uat': 'Nusa Digital UAT' };
let apiKey;
let session;
let memberships;
let isOwner;
let view;
let stream;
let cameraAttempt;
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
  video.hidden = true;
  preview.hidden = true;
  preview.removeAttribute('src');
  ui('capture').disabled = true;
  ui('confirm-clock').disabled = true;
}

function current(context) {
  return view === context && session === context.session;
}

async function refresh() {
  const company = companyPicker.value;
  const role = isOwner ? 'owner' : memberships.get(company);
  const context = { company, role, session };
  view = context;
  ui('employee').hidden = true;
  ui('management').hidden = true;
  ui('requests').hidden = true;
  ui('company-summary').replaceChildren();
  ui('request-list').replaceChildren();
  ui('more-requests').hidden = true;
  clockIn.disabled = true;
  clockOut.disabled = true;
  notice('Memuatkan rekod syarikat.');
  try {
    const record = await readCompany(company, context.session.idToken);
    if (!current(context)) return;
    if (!record.allowed) throw new Error('Akses ditolak oleh Firebase UAT.');
    ui('company-summary').append(card('Syarikat', record.name));
    notice('Akses dibenarkan: ' + record.name);
    if (role === 'employee') await showEmployee(context);
    if (role === 'owner' || role === 'hr') await showManagement(context);
  } catch (error) {
    if (current(context)) notice(error.message);
  }
}

async function showEmployee(context) {
  const attendance = await readAttendance(context.company, context.session);
  if (!current(context)) return;
  context.state = attendance.state;
  const inShift = context.state?.fields.clockedIn.booleanValue === true;
  ui('company-summary').append(card('Status kehadiran', inShift ? 'Sedang bekerja' : 'Di luar syif'));
  clockIn.disabled = inShift;
  clockOut.disabled = !inShift;
  ui('shifts').replaceChildren(...attendance.shifts.map(({ fields }) =>
    node('li', 'Masuk ' + labelTime(fields.clockInAt) + ' · Keluar ' + labelTime(fields.clockOutAt))
  ));
  if (!attendance.shifts.length) ui('shifts').append(node('li', 'Tiada rekod kehadiran.'));
  ui('employee').hidden = false;
  await showRequests(context, context.session.uid);
}

async function showManagement(context) {
  const [count, members] = await Promise.all([
    countClockedIn(context.company, context.session),
    listMembers(context.company, context.session)
  ]);
  if (!current(context)) return;
  ui('company-summary').append(card('Pekerja sedang Clock In', count));
  const staff = members.filter(record => record.fields?.active?.booleanValue && record.fields.role?.stringValue === 'employee');
  staffPicker.replaceChildren(new Option('Pilih pekerja', ''));
  for (const record of staff) {
    const uid = record.name.split('/').at(-1);
    staffPicker.append(new Option(record.fields.displayName?.stringValue || uid, uid));
  }
  ui('staff-attendance').textContent = staff.length ? 'Pilih pekerja untuk melihat sesi terkini.' : 'Tiada ahli dengan peranan pekerja.';
  ui('management').hidden = false;
}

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
    const kind = fields.kind.stringValue === 'cuti' ? 'Cuti' : 'Tuntutan ' + money.format(Number(fields.amountSen.integerValue) / 100);
    const dates = fields.date.stringValue === fields.endDate.stringValue ? fields.date.stringValue : fields.date.stringValue + ' hingga ' + fields.endDate.stringValue;
    const item = node('li', [kind, dates, fields.detail.stringValue, fields.status.stringValue].join(' · '));
    if (context.role === 'hr' && fields.status.stringValue === 'Menunggu') {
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
  more.onclick = () => showRequests(context, uid, records.at(-1)).catch(error => {
    if (current(context)) notice(error.message);
  });
}

staffPicker.addEventListener('change', async () => {
  const context = view;
  const uid = staffPicker.value;
  const panel = ui('staff-attendance');
  ui('requests').hidden = true;
  context.requestOperation = null;
  if (!uid) {
    panel.textContent = 'Pilih pekerja untuk melihat sesi terkini.';
    return;
  }
  panel.textContent = 'Memuatkan kehadiran.';
  try {
    await Promise.all([
      showRequests(context, uid),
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

async function openCamera(action) {
  resetCamera();
  const attempt = {};
  cameraAttempt = attempt;
  ui('camera-title').textContent = action + ' dengan selfie';
  ui('camera-status').textContent = 'Benarkan kamera depan untuk mengambil selfie.';
  dialog.showModal();
  try {
    const feed = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 640 } } });
    if (cameraAttempt !== attempt || !dialog.open) {
      feed.getTracks().forEach(track => track.stop());
      return;
    }
    stream = feed;
    video.srcObject = stream;
    video.hidden = false;
    await video.play();
    if (cameraAttempt === attempt && dialog.open) ui('capture').disabled = false;
  } catch {
    if (cameraAttempt === attempt && dialog.open) {
      resetCamera();
      ui('camera-status').textContent = 'Kamera tidak dapat dibuka. Benarkan akses kamera dan cuba lagi.';
    }
  }
}

clockIn.onclick = () => openCamera('Clock In');
clockOut.onclick = () => openCamera('Clock Out');
ui('cancel-clock').onclick = () => dialog.close();
dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
dialog.addEventListener('close', resetCamera);
window.addEventListener('pagehide', () => { dialog.close(); resetCamera(); });

ui('capture').onclick = () => {
  if (!video.videoWidth || !video.videoHeight) return;
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 480 / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
  let jpeg = canvas.toDataURL('image/jpeg', 0.72);
  if (jpeg.length > 120000) jpeg = canvas.toDataURL('image/jpeg', 0.45);
  if (jpeg.length > 120000 || !jpeg.startsWith('data:image/jpeg;base64,')) {
    ui('camera-status').textContent = 'Gambar melebihi had UAT. Cuba ambil semula.';
    return;
  }
  selfie = jpeg.split(',')[1];
  preview.src = jpeg;
  preview.hidden = false;
  video.hidden = true;
  stopCamera();
  ui('capture').disabled = true;
  ui('confirm-clock').disabled = false;
  ui('camera-status').textContent = 'Semak selfie sebelum menyimpan rekod kehadiran.';
};

ui('confirm-clock').onclick = async () => {
  const context = view;
  if (saving || !selfie || context.role !== 'employee') return;
  saving = true;
  ui('confirm-clock').disabled = true;
  ui('cancel-clock').disabled = true;
  ui('camera-status').textContent = 'Menyimpan ke Firebase UAT.';
  try {
    await recordAttendance(context.company, context.session, context.state, selfie);
    dialog.close();
    if (current(context)) await refresh();
  } catch (error) {
    ui('camera-status').textContent = error.message;
    ui('confirm-clock').disabled = false;
  } finally {
    saving = false;
    ui('cancel-clock').disabled = false;
  }
};

function updateRequestFields() {
  const claim = requestForm.elements.kind.value === 'tuntutan';
  ui('end-date').hidden = claim;
  requestForm.elements.endDate.disabled = claim;
  ui('amount').hidden = !claim;
  requestForm.elements.amount.disabled = !claim;
  requestForm.elements.amount.required = claim;
}

requestForm.elements.kind.onchange = updateRequestFields;
requestForm.onsubmit = async event => {
  event.preventDefault();
  const context = view;
  const { kind, detail, date, endDate, amount } = Object.fromEntries(new FormData(requestForm));
  if (!detail.trim() || (kind === 'cuti' && endDate < date)) {
    notice('Masukkan butiran dan pastikan tarikh akhir pada atau selepas tarikh mula.');
    return;
  }
  const button = requestForm.querySelector('button');
  button.disabled = true;
  try {
    await submitRequest(context.company, context.session, {
      kind, detail: detail.trim(), date, endDate: endDate || date, amountSen: amount ? Math.round(Number(amount) * 100) : 0
    });
    if (current(context)) {
      requestForm.reset();
      updateRequestFields();
      notice('Permohonan disimpan di Firebase UAT.');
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
  ({ apiKey } = await response.json());
  if (!apiKey) throw new Error();
  signIn.querySelector('button').disabled = false;
  notice('');
} catch {
  notice('Konfigurasi Firebase UAT belum tersedia.');
}

signIn.onsubmit = async event => {
  event.preventDefault();
  const button = signIn.querySelector('button');
  button.disabled = true;
  const { email, password } = Object.fromEntries(new FormData(signIn));
  signIn.reset();
  try {
    const account = await signInUat(apiKey, email, password);
    const ids = Object.keys(companies);
    const [owner, ...roles] = await Promise.all([
      hasUatOwnerRole(account.uid, account.idToken),
      ...ids.map(company => getMembership(company, account))
    ]);
    memberships = new Map(ids.map((id, index) => [id, roles[index]]).filter(([, role]) => role));
    if (!owner && !memberships.size) throw new Error('Akaun ini belum diberi peranan syarikat UAT.');
    isOwner = owner;
    session = account;
    companyPicker.replaceChildren(...(owner ? ids : [...memberships.keys()]).map(id => new Option(companies[id], id)));
    ui('heading').textContent = owner ? 'Dashboard Owner UAT' : 'Dashboard DMR HR UAT';
    signIn.hidden = true;
    ui('company-access').hidden = false;
    await refresh();
  } catch (error) {
    notice(error.message);
  } finally {
    button.disabled = false;
  }
};

companyPicker.onchange = refresh;
ui('refresh').onclick = refresh;
ui('sign-out').onclick = () => {
  session = undefined;
  view = undefined;
  ui('company-access').hidden = true;
  ui('company-summary').replaceChildren();
  ui('request-list').replaceChildren();
  ui('shifts').replaceChildren();
  staffPicker.replaceChildren();
  requestForm.reset();
  updateRequestFields();
  ui('heading').textContent = 'Dashboard Firebase UAT';
  signIn.hidden = false;
  signIn.elements.email.focus();
  notice('Log keluar.');
};
