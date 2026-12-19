import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { monthlyPayroll, ringgitToSen } from '../public/payroll-calculator.js';
import { configureFirebase } from '../public/firebase-access.js';
import { featureArray, integer, isPlatformAdmin, listPlatformRecords, provisionCompany, savePlatformRecord, simulateInvoicePayment, string, timestamp } from '../public/platform-data.js';
import { activateRegisteredEmployee, advanceTask, createKpi, createTask, listRequests, reviewRequest, updateKpi, acceptEmployeeInvite, cancelEmployeeInvite, getMembership, listEmployeeInvites, listMembers, listScheduledShifts, listWorkspace, publishSlip, saveEmployeeInvite, saveEmployeeProfile, saveScheduledShift, submitRequest } from '../public/uat-data.js';

const project = 'dmr360-hr-production';
const company = 'sherwanis-simulasi';
const fsHost = process.env.FIRESTORE_EMULATOR_HOST;
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
if (!/^127\.0\.0\.1:\d+$/.test(fsHost ?? '') || !/^127\.0\.0\.1:\d+$/.test(authHost ?? '')) {
  throw new Error('Run against the local Firebase emulators only.');
}
const request = globalThis.fetch;
const idApi = 'http://' + authHost + '/identitytoolkit.googleapis.com/v1/';
const firestore = 'http://' + fsHost + '/v1/projects/' + project + '/databases/(default)/documents/';
const bool = booleanValue => ({ booleanValue });
const password = 'Simulation-' + randomUUID();
const tag = randomUUID();

async function fetchJson(url, method, body, bearer) {
  const response = await request(url, {
    method,
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...(bearer && { Authorization: 'Bearer ' + bearer }) }
  });
  if (!response.ok) throw new Error(await response.text());
  return response.json();
}

function seed(path, fields) {
  return fetchJson(firestore + path, 'PATCH', { fields }, 'owner');
}

async function account(label, verified) {
  const email = label + '-' + tag + '@example.test';
  const options = { email, password, returnSecureToken: true };
  const created = await fetchJson(idApi + 'accounts:signUp?key=emulator', 'POST', options);
  if (verified) await fetchJson(idApi + 'projects/' + project + '/accounts:update', 'POST',
    { localId: created.localId, emailVerified: true }, 'owner');
  const result = await fetchJson(idApi + 'accounts:signInWithPassword?key=emulator', 'POST', options);
  return { uid: result.localId, idToken: result.idToken, email };
}

configureFirebase(project);
globalThis.fetch = (url, options) => {
  if (!url.startsWith('https://firestore.googleapis.com/')) throw new Error('Unexpected destination.');
  return request(url.replace('https://firestore.googleapis.com', 'http://' + fsHost), options);
};
const [admin, owner, worker, unverified] = await Promise.all([
  account('administrator', true), account('owner', true), account('worker', true), account('unverified', false)
]);
await Promise.all([
  seed('companies/' + company, { name: string('Syarikat simulasi') }),
  seed('platformAdmins/' + admin.uid, { active: bool(true) }),
  seed('platformAdmins/' + unverified.uid, { active: bool(true) }),
  seed('companies/' + company + '/members/' + owner.uid, { active: bool(true), role: string('owner') }),
  seed('companies/' + company + '/members/' + worker.uid, { active: bool(true), role: string('employee') })
]);
assert.equal(await isPlatformAdmin(admin), true);
assert.equal(await isPlatformAdmin(owner), false);
await assert.rejects(isPlatformAdmin(unverified), /ditolak/);
const [linkedWorker, unverifiedManager] = await Promise.all([
  account('linked-worker', false), account('unverified-manager', false)
]);
assert.equal(await getMembership(company, unverified), null);
await seed('companies/' + company + '/members/' + linkedWorker.uid, { active: bool(true), role: string('employee') });
await seed('companies/' + company + '/members/' + unverifiedManager.uid, { active: bool(true), role: string('hr') });
assert.equal(await getMembership(company, linkedWorker), 'employee');
assert.equal(await getMembership(company, unverifiedManager), null);
await assert.rejects(listMembers(company, linkedWorker), /ditolak/);
await seed('companies/' + company + '/members/' + linkedWorker.uid, { active: bool(false), role: string('employee') });
assert.equal(await getMembership(company, linkedWorker), null);

assert.equal((await listPlatformRecords(admin, 'companies')).length, 1);
await assert.rejects(listPlatformRecords(owner, 'companies'), /ditolak/);
await assert.rejects(listPlatformRecords(admin, 'companies/' + company + '/members'), /ditolak/);

const plan = { name: string('Bulanan'), priceSen: integer(9900), cycle: string('monthly'),
  features: featureArray(['leave', 'attendance']), status: string('active') };
await assert.rejects(savePlatformRecord(owner, 'salesPlans/starter', plan), /ditolak/);
await assert.rejects(savePlatformRecord(admin, 'salesPlans/starter', { ...plan, features: featureArray(['invalid']) }), /ditolak/);
await savePlatformRecord(admin, 'salesPlans/starter', plan);
const { name, status, ...terms } = plan;
const subscription = { ...terms, planId: string('starter'), planName: name, status,
  endAt: timestamp('2099-01-01T00:00:00Z') };
await assert.rejects(savePlatformRecord(admin, 'salesSubscriptions/' + company,
  { ...subscription, priceSen: integer(1) }), /ditolak/);
await savePlatformRecord(admin, 'salesSubscriptions/' + company, subscription);

const leave = { kind: 'cuti', date: '2026-12-19', endDate: '2026-12-19', detail: 'SIM', amountSen: 0 };
await submitRequest(company, worker, leave);
await assert.rejects(submitRequest(company, worker, { ...leave, kind: 'ot', minutes: 30 }), /ditolak/);
const shift = { date: '2026-12-19', start: '09:00', end: '17:00', note: 'Simulasi' };
await assert.rejects(saveScheduledShift(company, worker, worker.uid, shift), /ditolak/);
assert.throws(() => saveScheduledShift(company, owner, worker.uid, { ...shift, start: '18:00' }), /selepas/);
await saveScheduledShift(company, owner, worker.uid, shift);
const [savedShift] = await listScheduledShifts(company, worker, worker.uid);
assert.equal(savedShift.fields.start.stringValue, '09:00');
await assert.rejects(saveScheduledShift(company, owner, worker.uid, shift));
await saveScheduledShift(company, owner, worker.uid, { ...shift, end: '18:00', previous: savedShift });
assert.equal((await listScheduledShifts(company, worker, worker.uid))[0].fields.end.stringValue, '18:00');

const invoiceId = randomUUID().toUpperCase();
const invoice = {
  companyId: string(company), amountSen: integer(9900), planName: string('Bulanan'),
  dueOn: string('2026-12-31'), status: string('unpaid')
};
await assert.rejects(savePlatformRecord(worker, 'salesInvoices/' + invoiceId, invoice), /ditolak/);
await assert.rejects(savePlatformRecord(admin, 'salesInvoices/' + invoiceId, { ...invoice, amountSen: integer(1) }), /ditolak/);
await savePlatformRecord(admin, 'salesInvoices/' + invoiceId, invoice);
const [unpaid] = await listPlatformRecords(admin, 'salesInvoices');
const simulatedOn = '2026-12-19';
await assert.rejects(savePlatformRecord(admin, 'salesInvoices/' + invoiceId,
  { ...invoice, status: string('paid'), paidOn: string(simulatedOn) }, unpaid), /ditolak/);
await simulateInvoicePayment(admin, unpaid, simulatedOn);
assert.equal((await listPlatformRecords(admin, 'salesInvoices'))[0].fields.status.stringValue, 'paid');
assert.equal((await listPlatformRecords(admin, 'salesPayments'))[0].fields.reference.stringValue, 'INV-' + invoiceId);
await assert.rejects(simulateInvoicePayment(admin, unpaid, simulatedOn));

const [savedPlan] = await listPlatformRecords(admin, 'salesPlans');
await savePlatformRecord(admin, 'salesPlans/starter', { ...plan, status: string('archived') }, savedPlan);
const [savedSubscription] = await listPlatformRecords(admin, 'salesSubscriptions');
await savePlatformRecord(admin, 'salesSubscriptions/' + company,
  { ...subscription, status: string('suspended') }, savedSubscription);
await assert.rejects(submitRequest(company, worker, leave), /ditolak/);

const payment = { companyId: string(company), reference: string('SIM-PAY'), amountSen: integer(9900), paidOn: string('2026-12-19') };
const path = 'salesPayments/' + company + '__SIM-PAY';
await assert.rejects(savePlatformRecord(worker, path, payment), /ditolak/);
await savePlatformRecord(admin, path, payment);
const savedPayment = (await listPlatformRecords(admin, 'salesPayments')).find(row => row.fields.reference.stringValue === 'SIM-PAY');
await assert.rejects(savePlatformRecord(admin, path, payment));
await assert.rejects(savePlatformRecord(admin, path, { ...payment, amountSen: integer(1) }, savedPayment), /ditolak/);
console.log('PASS: verified Super Admin, company directory, versioned plan terms, feature access, suspension, unique payment, and role isolation.');
console.log('PASS: jadual syif, kawalan peranan, invois, transaksi atomik bayaran simulasi dan sekatan bayaran berganda.');

const [customerOwner, customerEmployee] = await Promise.all([account('customer-owner', true), account('customer-worker', true)]);
const customer = 'pelanggan-' + randomUUID().slice(0, 8);
const companyInput = { id: customer, name: 'Pelanggan Simulasi', ownerUid: customerOwner.uid, ownerName: 'Admin Pelanggan' };
await assert.rejects(provisionCompany(owner, companyInput), /ditolak/);
await provisionCompany(admin, companyInput);
await assert.rejects(provisionCompany(admin, companyInput));
assert.equal(await getMembership(customer, customerOwner), null);

await savePlatformRecord(admin, 'salesPlans/customer', { ...plan, name: string('Pelanggan') });
await savePlatformRecord(admin, 'salesSubscriptions/' + customer, {
  ...subscription, planId: string('customer'), planName: string('Pelanggan')
});
assert.equal(await getMembership(customer, customerOwner), 'owner');
await assert.rejects(listMembers(customer, owner), /ditolak/);

const employee = { displayName: 'Pekerja Ujian', staffNumber: 'A101', jobTitle: 'Eksekutif', department: 'Operasi', active: true, baseSalarySen: 260000 };
await assert.rejects(saveEmployeeInvite(customer, worker, customerEmployee.email, employee), /ditolak/);
await saveEmployeeInvite(customer, customerOwner, customerEmployee.email, employee);
await assert.rejects(acceptEmployeeInvite(customer, worker, customerEmployee.email), /ditolak/);
await assert.rejects(listEmployeeInvites(customer, customerEmployee), /ditolak/);
await saveEmployeeInvite(customer, customerOwner, unverified.email, employee);
await assert.rejects(acceptEmployeeInvite(customer, unverified, unverified.email), /ditolak/);
const pending = (await listEmployeeInvites(customer, customerOwner)).find(row => row.name.endsWith('/' + unverified.email));
await cancelEmployeeInvite(customer, customerOwner, unverified.email, pending);
assert.equal(await acceptEmployeeInvite(customer, customerEmployee, customerEmployee.email), true);
assert.equal(await acceptEmployeeInvite(customer, customerEmployee, customerEmployee.email), false);
assert.equal(await getMembership(customer, customerEmployee), 'employee');
assert.equal(await getMembership(company, customerEmployee), null);
await assert.rejects(listMembers(customer, customerEmployee), /ditolak/);
await assert.rejects(listMembers(customer, admin), /ditolak/);
const workerRecord = (await listMembers(customer, customerOwner)).find(row => row.name.endsWith('/' + customerEmployee.uid));
assert.equal(workerRecord.fields.baseSalarySen.integerValue, '260000');
const payroll = monthlyPayroll({ period: '2026-12', grossSen: 260000, epfWageSen: 260000, sipWageSen: 260000, advanceSen: 10000, otherSen: 0 });
assert.equal(payroll.epfEmployeeSen, 28600);
assert.equal(payroll.epfEmployerSen, 33800);
assert.equal(payroll.sipEmployeeSen, 510);
assert.equal(payroll.deductionsSen, 39110);
assert.equal(ringgitToSen('5000.01'), 500001);
const band = monthlyPayroll({ ...payroll, grossSen: 500001, epfWageSen: 500001, sipWageSen: 500001 });
assert.equal(band.epfEmployeeSen, 56100);
assert.equal(band.epfEmployerSen, 61200);
const cap = monthlyPayroll({ ...payroll, grossSen: 630000, epfWageSen: 630000, sipWageSen: 630000 });
assert.equal(cap.sipEmployeeSen, 1190);
await assert.rejects(publishSlip(customer, customerOwner, customerEmployee.uid, payroll), /ditolak/);
await savePlatformRecord(admin, 'salesPlans/customer-payroll', { ...plan, name: string('Ujian Gaji'), features: featureArray(['payslips']) });
const oldCustomerSubscription = (await listPlatformRecords(admin, 'salesSubscriptions')).find(row => row.name.endsWith('/' + customer));
await savePlatformRecord(admin, 'salesSubscriptions/' + customer, {
  ...subscription, features: featureArray(['payslips']), planId: string('customer-payroll'), planName: string('Ujian Gaji')
}, oldCustomerSubscription);
await assert.rejects(publishSlip(customer, customerOwner, customerEmployee.uid, { ...payroll, deductionsSen: 1 }), /ditolak/);
await publishSlip(customer, customerOwner, customerEmployee.uid, payroll);
assert.equal((await listWorkspace(customer, customerEmployee, customerEmployee.uid, 'slips'))[0].fields.advanceSen.integerValue, '10000');

await assert.rejects(saveEmployeeProfile(customer, worker, customerEmployee.uid, employee, workerRecord), /ditolak/);
await saveEmployeeProfile(customer, customerOwner, customerEmployee.uid, { ...employee, active: false }, workerRecord);
assert.equal((await listMembers(customer, customerOwner)).find(row => row.name.endsWith('/' + customerEmployee.uid)).fields.email.stringValue, customerEmployee.email);
assert.equal(await getMembership(customer, customerEmployee), null);
console.log('PASS: company onboarding, subscription gate, employee directory and tenant isolation.');

const newWorker = await account('new-worker', false);
const allFeatures = ['attendance', 'leave', 'overtime', 'claims', 'tasks', 'kpi', 'payslips'];
const fullPlan = { ...plan, name: string('HR Simulasi Lengkap'), features: featureArray(allFeatures) };
await savePlatformRecord(admin, 'salesPlans/hr-complete', fullPlan);
const previousSimulation = (await listPlatformRecords(admin, 'salesSubscriptions')).find(record => record.name.endsWith('/' + company));
await savePlatformRecord(admin, 'salesSubscriptions/' + company, {
  ...subscription, planId: string('hr-complete'), planName: fullPlan.name, features: fullPlan.features
}, previousSimulation);

await saveEmployeeInvite(company, owner, newWorker.email, employee);
await assert.rejects(activateRegisteredEmployee(company, worker, newWorker.uid, newWorker.email, employee), /ditolak/);
await activateRegisteredEmployee(company, owner, newWorker.uid, newWorker.email, employee);
assert.equal(await getMembership(company, newWorker), 'employee');
assert.equal(await getMembership(customer, newWorker), null);
assert.equal((await listEmployeeInvites(company, owner)).some(record => record.name.endsWith('/' + newWorker.email)), false);

await submitRequest(company, newWorker, leave);
await submitRequest(company, newWorker, { ...leave, kind: 'ot', minutes: 60 });
await submitRequest(company, newWorker, { ...leave, kind: 'tuntutan', amountSen: 4500 });
const submitted = await listRequests(company, owner, newWorker.uid);
assert.equal(submitted.length, 3);
for (const entry of submitted) await reviewRequest(owner, entry, 'Diluluskan');
assert.ok((await listRequests(company, newWorker, newWorker.uid)).every(entry => entry.fields.status.stringValue === 'Diluluskan'));
await createTask(company, owner, newWorker.uid, { title: 'Ujian arahan kerja', date: leave.date });
let [task] = await listWorkspace(company, newWorker, newWorker.uid, 'tasks');
await advanceTask(newWorker, task);
[task] = await listWorkspace(company, newWorker, newWorker.uid, 'tasks');
assert.equal(task.fields.status.stringValue, 'Diterima');
await advanceTask(newWorker, task, 'Selesai dalam simulasi');
assert.equal((await listWorkspace(company, owner, newWorker.uid, 'tasks'))[0].fields.status.stringValue, 'Siap');
await createKpi(company, owner, newWorker.uid, { title: 'Ujian KPI', period: '2026-12', target: 10, actual: 0 });
const [kpi] = await listWorkspace(company, newWorker, newWorker.uid, 'kpis');
await assert.rejects(updateKpi(newWorker, kpi, 5), /ditolak/);
await updateKpi(owner, kpi, 5);
assert.equal((await listWorkspace(company, newWorker, newWorker.uid, 'kpis'))[0].fields.actual.integerValue, '5');
await publishSlip(company, owner, newWorker.uid, payroll);
assert.equal((await listWorkspace(company, newWorker, newWorker.uid, 'slips'))[0].fields.grossSen.integerValue, '260000');
await assert.rejects(listWorkspace(company, worker, newWorker.uid, 'slips'), /ditolak/);
console.log('PASS: direct employee account, leave, overtime, claims, work assignment, KPI and payslip in Sherwanis Simulasi.');
