import { audit, payrollInputs } from './workflows.js';

export const plans = [
  { title: 'Asas', price: 49, seats: 10, description: 'Direktori pekerja, cuti dan kehadiran asas.' },
  { title: 'Payroll', price: 99, seats: 15, description: 'Ciri Asas, tuntutan, payroll dan slip digital.' },
  { title: 'Bisnes', price: 199, seats: 30, description: 'Ciri Payroll, syif, berbilang cawangan dan kelulusan mengikut peranan.' },
  { title: 'Kumpulan', price: null, seats: null, description: 'Berbilang entiti, laporan kumpulan dan integrasi perakaunan.' }
];

export function makeCompany(name, employees) {
  return {
    name,
    employees,
    currentEmployee: employees[0].id,
    attendance: [],
    records: {},
    audit: [],
    requests: [{ id: 1, employee: employees[0].id, type: 'Cuti', detail: 'Cuti tahunan', status: 'Menunggu' }],
    payroll: null
  };
}

export function currentPeriod(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { year: 'numeric', month: '2-digit', timeZone: 'Asia/Kuala_Lumpur' }).format(now);
}

export function payrollAction(company, role) {
  const run = company.payroll;
  if (!run && role === 'hr' && company.employees.length) return 'generate';
  if (run?.status === 'Draf' && role === 'hr') return 'submit';
  if (run?.status === 'Menunggu Finance' && role === 'finance') return 'approve';
  if (run?.status === 'Diluluskan' && role === 'hr') return 'close';
  return null;
}

export function advancePayroll(company, role, action) {
  if (!action || payrollAction(company, role) !== action) return false;
  if (action === 'generate') {
    const period = currentPeriod();
    company.payroll = {
      status: 'Draf',
      period,
      lines: company.employees.map(employee => ({
        id: employee.id,
        name: employee.name,
        baseSen: employee.baseSen,
        ...payrollInputs(company, employee.id, period)
      }))
    };
  } else {
    const statuses = { submit: 'Menunggu Finance', approve: 'Diluluskan', close: 'Ditutup' };
    company.payroll.status = statuses[action];
  }
  audit(company, 'payroll', role, { id: company.payroll.period, status: company.payroll.status });
  return true;
}
