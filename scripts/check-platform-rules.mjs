import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { configureFirebase } from '../public/firebase-access.js';
import { featureArray, integer, isPlatformAdmin, listPlatformRecords, savePlatformRecord, string, timestamp } from '../public/platform-data.js';
import { submitRequest } from '../public/uat-data.js';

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
  return { uid: result.localId, idToken: result.idToken };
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
assert.equal((await listPlatformRecords(admin, 'companies')).length, 1);
await assert.rejects(listPlatformRecords(owner, 'companies'), /ditolak/);
await assert.rejects(listPlatformRecords(admin, 'companies/' + company + '/members'), /ditolak/);

const plan = { name: string('Bulanan'), priceSen: integer(9900), cycle: string('monthly'),
  features: featureArray(['leave']), status: string('active') };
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
const [savedPayment] = await listPlatformRecords(admin, 'salesPayments');
await assert.rejects(savePlatformRecord(admin, path, payment));
await assert.rejects(savePlatformRecord(admin, path, { ...payment, amountSen: integer(1) }, savedPayment), /ditolak/);
console.log('PASS: verified Super Admin, company directory, versioned plan terms, feature access, suspension, unique payment, and role isolation.');
