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
