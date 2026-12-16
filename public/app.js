import { advancePayroll, makeCompany, payrollAction, plans } from './model.js';
import { addRecord, audit, updateRecord, workflows } from './workflows.js';
import { reportsPage, timesheetPage, workflowPage } from './workspace-ui.js';

const companies = {
  meridian: makeCompany('Meridian Niaga', [
    { id: 'MER-001', name: 'Amira (Demo)', department: 'Operasi', baseSen: 320000 },
    { id: 'MER-002', name: 'Hafiz (Demo)', department: 'Jualan', baseSen: 285000 }
  ]),
  nusa: makeCompany('Nusa Digital', [
    { id: 'NUS-001', name: 'Leena (Demo)', department: 'Teknologi', baseSen: 420000 }
  ])
};

const companyPicker = document.querySelector('#company');
const rolePicker = document.querySelector('#role');
const view = document.querySelector('#view');
const notice = document.querySelector('#notice');
const money = new Intl.NumberFormat('ms-MY', { style: 'currency', currency: 'MYR' });
const time = new Intl.DateTimeFormat('ms-MY', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kuala_Lumpur' });
const actionLabels = {
  generate: 'Jana draf contoh', submit: 'Hantar kepada Finance',
  approve: 'Luluskan draf', close: 'Tutup dan terbit slip contoh'
};

function escapeText(value) {
  const escapes = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value).replace(/[&<>"']/g, character => escapes[character]);
}

function table(headers, rows) {
  if (!rows.length) return '<p>Tiada rekod.</p>';
  const heading = headers.map(item => '<th scope="col">' + escapeText(item) + '</th>').join('');
  return '<div class="table-wrap"><table><thead><tr>' + heading + '</tr></thead><tbody>'
    + rows.map(row => '<tr>' + row.map(item => '<td>' + item + '</td>').join('') + '</tr>').join('')
    + '</tbody></table></div>';
}

function page(title, detail, content) {
  return '<h1 id="title">' + title + '</h1><p>' + detail + '</p>' + content;
}

function overview(company, role) {
  const employee = company.employees.find(item => item.id === company.currentEmployee);
  const isEmployee = role === 'employee';
  const requests = company.requests.filter(item => item.status === 'Menunggu' && (!isEmployee || item.employee === employee.id));
  const payroll = isEmployee && company.payroll?.status !== 'Ditutup' ? '—' : company.payroll?.status ?? 'Belum dijana';
  const cards = [
    [isEmployee ? 'Profil saya' : 'Pekerja aktif', isEmployee ? employee.name : company.employees.length],
    [isEmployee ? 'Permohonan saya menunggu' : 'Permohonan menunggu', requests.length],
    [isEmployee ? 'Slip contoh' : 'Kitaran payroll contoh', role === 'manager' ? '—' : payroll]
  ];
  return page('Ringkasan', 'Ruang kerja ' + escapeText(company.name) + '. Perubahan demo dipadam apabila halaman dimuat semula.',
    '<div class="grid">' + cards.map(([label, value]) => '<div class="card">' + label + '<strong>' + escapeText(value) + '</strong></div>').join('') + '</div>');
}

function employeesPage(company, role) {
  const employees = role === 'employee' ? company.employees.filter(item => item.id === company.currentEmployee) : company.employees;
  const form = role === 'hr' ? '<form id="add-employee"><label>Nama contoh<input name="name" required maxlength="60"></label><label>Jabatan<input name="department" required maxlength="50"></label><label>Gaji asas contoh (RM)<input name="base" type="number" min="0" max="999999" step="0.01" required></label><button>Tambah pekerja contoh</button></form>' : '';
  return page('Pekerja', 'Direktori pekerja simulasi bagi syarikat terpilih.',
    form + table(['ID', 'Nama', 'Jabatan'], employees.map(item => [item.id, escapeText(item.name), escapeText(item.department)])));
}

function attendancePage(company, role) {
  const ownRecords = company.attendance.filter(item => item.id === company.currentEmployee);
  const action = ownRecords.at(-1)?.action === 'Masuk' ? 'Keluar' : 'Masuk';
  const button = role === 'employee' ? '<button type="button" data-clock="' + action + '">Rekod waktu ' + action.toLowerCase() + '</button>' : '';
  const entries = role === 'employee' ? ownRecords : company.attendance;
  return page('Kehadiran', 'Rekod waktu demo menggunakan zon Asia/Kuala_Lumpur.',
    button + table(['ID pekerja', 'Tindakan', 'Waktu'], [...entries].reverse().map(item => [item.id, item.action, escapeText(time.format(item.timestamp))])));
}

function requestsPage(company, role) {
  const requests = role === 'employee' ? company.requests.filter(item => item.employee === company.currentEmployee) : company.requests;
  const form = role === 'employee' ? '<form id="add-request"><label>Jenis cuti<select name="category"><option>Tahunan</option><option>Sakit</option><option>Tanpa gaji</option></select></label><label>Tarikh mula<input type="date" name="date" required></label><label>Tarikh akhir<input type="date" name="end" required></label><label>Sebab contoh<input name="detail" required maxlength="100"></label><button>Hantar permohonan</button></form>' : '';
  const canReview = ['hr', 'manager'].includes(role);
  return page('Cuti', 'Permohonan cuti mengikut tarikh. Pengurus atau HR membuat keputusan.',
    form + table(['ID pekerja', 'Jenis', 'Tempoh', 'Butiran', 'Status', 'Tindakan'], requests.map(item => [
      escapeText(item.employee), escapeText(item.category ?? item.type), item.date ? escapeText(item.date + ' hingga ' + item.end) : '—', escapeText(item.detail), item.status,
      canReview && item.status === 'Menunggu'
        ? '<button type="button" data-request="' + item.id + '" data-decision="Diluluskan">Lulus</button> <button class="secondary" type="button" data-request="' + item.id + '" data-decision="Ditolak">Tolak</button>'
        : '—'
    ])));
}

function payrollPage(company, role) {
  if (role === 'manager') return page('Payroll', 'Slip gaji tersedia kepada pekerja dan urusan payroll kepada HR serta Finance.', '');
  const run = company.payroll;
  const action = payrollAction(company, role);
  const actionButton = action ? '<button type="button" data-payroll="' + action + '">' + actionLabels[action] + '</button>' : '';
  const lines = role === 'employee' ? (run?.status === 'Ditutup' ? run.lines.filter(item => item.id === company.currentEmployee) : []) : run?.lines ?? [];
  const period = run && (role !== 'employee' || lines.length)
    ? '<p><strong>' + escapeText(run.period) + '</strong> · ' + run.status + '</p>'
    : '';
  return page('Payroll', 'Jumlah simulasi sebelum caruman, cukai atau pindahan bank.',
    period + actionButton + table(['ID', 'Pekerja', 'Gaji asas', 'Lebih masa', 'Tuntutan', 'Jumlah contoh'], lines.map(item => [
      escapeText(item.id), escapeText(item.name), money.format(item.baseSen / 100), money.format(item.overtimeSen / 100),
      money.format(item.claimSen / 100), money.format((item.baseSen + item.overtimeSen + item.claimSen) / 100)
    ])));
}

function plansPage() {
  return page('Pakej', 'Cadangan harga bulanan untuk semakan. Langganan belum dibuka.',
    '<div class="grid">' + plans.map(plan =>
      '<div class="card"><h2>' + plan.title + '</h2><strong>' + (plan.price === null ? 'Sebut harga' : 'RM' + plan.price + '/bulan') +
      '</strong><p>' + (plan.seats === null ? 'Had mengikut kontrak' : 'Sehingga ' + plan.seats + ' pekerja') + '</p><p>' + plan.description + '</p></div>'
    ).join('') + '</div>');
}

const ui = { escape: escapeText, table, page, money, time };
const pages = new Map([
  ['ringkasan', overview], ['pekerja', employeesPage], ['kehadiran', attendancePage],
  ['permohonan', requestsPage], ['payroll', payrollPage], ['pakej', plansPage],
  ['timesheet', (company, role) => timesheetPage(company, role, ui)],
  ['laporan', (company, role) => reportsPage(company, role, ui)]
]);
for (const module of Object.keys(workflows)) {
  pages.set(module, (company, role) => workflowPage(module, company, role, ui));
}

function render(message = '') {
  const requestedPage = location.hash.slice(1);
  const currentPage = pages.has(requestedPage) ? requestedPage : 'ringkasan';
  const company = companies[companyPicker.value];
  document.querySelector('#active-company').textContent = company.name;
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === '#' + currentPage) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  view.innerHTML = pages.get(currentPage)(company, rolePicker.value);
  notice.textContent = message;
}

view.addEventListener('submit', event => {
  event.preventDefault();
  const company = companies[companyPicker.value];
  const role = rolePicker.value;
  const values = new FormData(event.target);
  if (event.target.dataset.workflow) {
    const error = addRecord(company, event.target.dataset.workflow, role, values);
    if (error) {
      notice.textContent = error;
      return;
    }
    return render('Rekod contoh disimpan.');
  }
  if (event.target.id === 'add-employee' && role === 'hr') {
    const name = values.get('name').trim();
    const department = values.get('department').trim();
    if (!name || !department) return render('Isi nama dan jabatan contoh.');
    const prefix = company.currentEmployee.split('-')[0];
    const id = prefix + '-' + String(company.employees.length + 1).padStart(3, '0');
    company.employees.push({ id, name, department, baseSen: Math.round(Number(values.get('base')) * 100) });
    render('Pekerja contoh ditambah.');
  }
  if (event.target.id === 'add-request' && role === 'employee') {
    const detail = values.get('detail').trim();
    const date = values.get('date');
    const end = values.get('end');
    if (!detail || !date || !end || end < date) {
      notice.textContent = 'Isi sebab dan pastikan tarikh akhir pada atau selepas tarikh mula.';
      return;
    }
    if (company.requests.some(record => record.employee === company.currentEmployee && record.type === 'Cuti' &&
      record.status !== 'Ditolak' && record.date && record.date <= end && record.end >= date)) {
      notice.textContent = 'Tarikh bertindih dengan permohonan sedia ada.';
      return;
    }
    const request = { id: company.requests.length + 1, employee: company.currentEmployee, type: 'Cuti', category: values.get('category'), detail, date, end, status: 'Menunggu' };
    company.requests.push(request);
    audit(company, 'cuti', role, request);
    render('Permohonan contoh dihantar.');
  }
});

view.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const company = companies[companyPicker.value];
  const role = rolePicker.value;
  if (button.dataset.clock && role === 'employee') {
    company.attendance.push({ id: company.currentEmployee, action: button.dataset.clock, timestamp: new Date() });
    render('Kehadiran contoh direkod.');
  }
  if (button.dataset.workflow && button.dataset.record) {
    const updated = updateRecord(company, button.dataset.workflow, role, Number(button.dataset.record), button.dataset.status);
    return render(updated ? 'Keputusan contoh direkod.' : 'Rekod dikunci atau tindakan tiada dalam peranan ini.');
  }
  if (button.dataset.request && ['hr', 'manager'].includes(role)) {
    const request = company.requests.find(item => item.id === Number(button.dataset.request) && item.status === 'Menunggu');
    if (request) {
      if (!['Diluluskan', 'Ditolak'].includes(button.dataset.decision)) return;
      request.status = button.dataset.decision;
      audit(company, 'cuti', role, request);
      render('Keputusan permohonan contoh direkod.');
    }
  }
  if (button.dataset.payroll && advancePayroll(company, role, button.dataset.payroll)) {
    render('Status payroll contoh dikemas kini.');
  }
});

companyPicker.addEventListener('change', () => render());
rolePicker.addEventListener('change', () => render());
window.addEventListener('hashchange', () => render());
render();
