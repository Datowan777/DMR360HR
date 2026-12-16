import { availableTransitions, recordList, workflows } from './workflows.js';

export function workflowPage(module, company, role, ui) {
  const { escape, table, page, money } = ui;
  const config = workflows[module];
  const records = recordList(company, module, role);
  const employeeNames = new Map(company.employees.map(employee => [employee.id, employee.name]));
  const fields = config.fields.map(field => {
    const input = field.type === 'employee'
      ? '<select name="' + field.name + '">' + [...employeeNames].map(([id, name]) =>
        '<option value="' + escape(id) + '">' + escape(name) + '</option>').join('') + '</select>'
      : '<input name="' + field.name + '" type="' + field.type + '" required' +
        (field.type === 'number' ? ' min="' + field.min + '" max="' + field.max + '" step="' + field.step + '"' : '') +
        (field.type === 'text' ? ' maxlength="240"' : '') + '>';
    return '<label>' + field.label + input + '</label>';
  });
  const form = config.create.includes(role)
    ? '<form data-workflow="' + module + '">' + fields.join('') + '<button>Simpan rekod contoh</button></form>'
    : '';
  const rows = records.map(record => {
    const actions = availableTransitions(module, record, role).map(action =>
      '<button type="button" data-workflow="' + module + '" data-record="' + record.id + '" data-status="' + action.to + '">' + action.label + '</button>'
    ).join(' ');
    return [
      ...config.fields.map(field => escape(field.type === 'employee' ? employeeNames.get(record[field.name]) : field.type === 'number' ? money.format(record[field.name] / 100) : record[field.name])),
      escape(record.status),
      actions || '—'
    ];
  });
  const calendar = module === 'takwim' ? leaveCalendar(company, role, ui) : '';
  return page(config.title, config.description, form + table([...config.fields.map(field => field.label), 'Status', 'Tindakan'], rows) + calendar);
}

function leaveCalendar(company, role, { escape, table }) {
  const leave = company.requests.filter(record => record.type === 'Cuti' && record.status === 'Diluluskan' && record.date &&
    (role !== 'employee' || record.employee === company.currentEmployee));
  return '<h2>Cuti diluluskan</h2>' + table(['Pekerja', 'Tarikh mula', 'Tarikh akhir'],
    leave.map(record => [escape(record.employee), escape(record.date), escape(record.end)]));
}

export function timesheetPage(company, role, { escape, table, page, time }) {
  const records = role === 'employee' ? company.attendance.filter(item => item.id === company.currentEmployee) : company.attendance;
  const sessions = [];
  const open = new Map();
  for (const record of records) {
    if (record.action === 'Masuk') {
      const session = { id: record.id, start: record.timestamp, end: null };
      sessions.push(session);
      open.set(record.id, session);
    } else if (open.has(record.id)) {
      open.get(record.id).end = record.timestamp;
      open.delete(record.id);
    }
  }
  const rows = sessions.reverse().map(item => [
    escape(item.id), escape(time.format(item.start)), item.end ? escape(time.format(item.end)) : 'Sedang bekerja',
    item.end ? Math.round((item.end - item.start) / 60000) + ' min' : '—'
  ]);
  return page('Lembaran masa', 'Tempoh kerja berdasarkan pasangan waktu masuk dan keluar.', table(['Pekerja', 'Masuk', 'Keluar', 'Tempoh'], rows));
}

export function reportsPage(company, role, { escape, table, page, money, time }) {
  if (!['hr', 'finance'].includes(role)) return page('Laporan & audit', 'Laporan ini tersedia kepada HR dan Finance.', '');
  const yearly = company.payroll?.status === 'Ditutup'
    ? company.payroll.lines.map(line => [escape(line.id), escape(company.payroll.period), money.format(line.baseSen / 100), money.format(line.overtimeSen / 100), money.format(line.claimSen / 100)])
    : [];
  const log = [...company.audit].reverse().map(entry => [
    escape(time.format(entry.time)), escape(workflows[entry.module]?.title ?? entry.module), escape(entry.role), escape(entry.id), escape(entry.status)
  ]);
  return page('Laporan & audit', 'Ringkasan penggajian contoh menyokong semakan dalaman. Borang rasmi dan eksport berkanun masih diperlukan.',
    '<h2>Ringkasan bagi semakan tahunan</h2>' + table(['ID', 'Tempoh', 'Gaji asas', 'Lebih masa', 'Tuntutan'], yearly) +
    '<h2>Jejak audit demo</h2>' + table(['Masa', 'Modul', 'Peranan', 'Rekod', 'Status'], log));
}
