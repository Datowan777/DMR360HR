import test from 'node:test';
import assert from 'node:assert/strict';
import { advancePayroll, currentPeriod, makeCompany } from '../public/model.js';

test('payroll needs separate roles and keeps the original salary snapshot', () => {
  const company = makeCompany('Demo A', [{ id: 'A1', name: 'A', baseSen: 250000 }]);
  assert.equal(advancePayroll(company, 'finance', 'generate'), false);
  assert.equal(advancePayroll(company, 'hr', 'generate'), true);
  company.employees[0].baseSen = 300000;
  assert.equal(company.payroll.lines[0].baseSen, 250000);
  assert.equal(advancePayroll(company, 'hr', 'close'), false);
  assert.equal(advancePayroll(company, 'hr', 'submit'), true);
  assert.equal(advancePayroll(company, 'hr', 'approve'), false);
  assert.equal(advancePayroll(company, 'finance', 'approve'), true);
  assert.equal(advancePayroll(company, 'hr', 'close'), true);
  assert.equal(advancePayroll(company, 'hr', 'generate'), false);
});

test('simulated companies have independent records', () => {
  const companyA = makeCompany('Demo A', [{ id: 'A1', name: 'A', baseSen: 250000 }]);
  const companyB = makeCompany('Demo B', [{ id: 'B1', name: 'B', baseSen: 120000 }]);
  advancePayroll(companyA, 'hr', 'generate');
  companyA.requests[0].status = 'Diluluskan';
  assert.equal(companyB.payroll, null);
  assert.equal(companyB.requests[0].status, 'Menunggu');
});

test('the payroll month follows Malaysian local time', () => {
  assert.equal(currentPeriod(new Date('2026-12-31T16:00:00Z')), '2027-01');
});

test('approved claims and overtime enter the same company and period once', async () => {
  const { addRecord, recordList, updateRecord } = await import('../public/workflows.js');
  const a = makeCompany('Demo A', [{ id: 'A1', name: 'A', baseSen: 250000 }]);
  const b = makeCompany('Demo B', [{ id: 'B1', name: 'B', baseSen: 200000 }]);
  const date = currentPeriod() + '-01';
  const claim = new Map(Object.entries({ date, detail: 'Parking', amount: '20.50', reference: 'SIM-01' }));
  const overtime = new Map(Object.entries({ date, start: '18:00', end: '19:30', amount: '35.00', detail: 'Demo' }));
  assert.equal(addRecord(a, 'tuntutan-wang', 'hr', claim), 'Peranan ini tidak boleh menambah rekod.');
  assert.equal(addRecord(a, 'tuntutan-wang', 'employee', claim), null);
  assert.equal(updateRecord(a, 'tuntutan-wang', 'finance', 1, 'Diluluskan'), false);
  assert.equal(updateRecord(a, 'tuntutan-wang', 'manager', 1, 'Menunggu Finance'), true);
  assert.equal(updateRecord(a, 'tuntutan-wang', 'finance', 1, 'Diluluskan'), true);
  assert.equal(updateRecord(a, 'tuntutan-wang', 'finance', 1, 'Diluluskan'), false);
  assert.equal(addRecord(a, 'lebih-masa', 'employee', overtime), null);
  assert.equal(updateRecord(a, 'lebih-masa', 'manager', 1, 'Diluluskan'), true);
  assert.equal(recordList(b, 'lebih-masa', 'finance').length, 0);
  assert.equal(advancePayroll(a, 'hr', 'generate'), true);
  assert.equal(advancePayroll(b, 'hr', 'generate'), true);
  assert.equal(a.payroll.lines[0].claimSen, 2050);
  assert.equal(a.payroll.lines[0].overtimeSen, 3500);
  assert.equal(b.payroll.lines[0].claimSen, 0);
  assert.equal(b.payroll.lines[0].overtimeSen, 0);
  assert.match(addRecord(a, 'tuntutan-wang', 'employee', claim), /dijana/);
  assert.equal(a.audit.length, 6);
});

test('employee only sees their own published HR records', async () => {
  const { addRecord, recordList, updateRecord } = await import('../public/workflows.js');
  const company = makeCompany('Demo', [{ id: 'A1' }, { id: 'A2' }]);
  for (const employee of ['A1', 'A2']) {
    const input = new Map(Object.entries({ employee, date: '2026-12-01', title: 'Surat', detail: 'Demo' }));
    assert.equal(addRecord(company, 'surat', 'hr', input), null);
  }
  assert.deepEqual(recordList(company, 'surat', 'employee'), []);
  assert.equal(updateRecord(company, 'surat', 'manager', 1, 'Diterbitkan'), false);
  assert.equal(updateRecord(company, 'surat', 'hr', 1, 'Diterbitkan'), true);
  assert.equal(updateRecord(company, 'surat', 'hr', 2, 'Diterbitkan'), true);
  assert.deepEqual(recordList(company, 'surat', 'employee').map(record => record.employee), ['A1']);
});
