import { firestoreRoot } from './firebase-access.js';

export const features = {
  attendance: 'Kehadiran',
  leave: 'Cuti',
  overtime: 'Kerja lebih masa (OT)',
  claims: 'Tuntutan',
  tasks: 'Arahan kerja',
  kpi: 'KPI',
  payslips: 'Slip gaji simulasi'
};

export const string = stringValue => ({ stringValue });
export const integer = value => ({ integerValue: String(value) });
export const featureArray = items => ({ arrayValue: { values: items.map(string) } });
export const timestamp = timestampValue => ({ timestampValue });

export function recordId(record) {
  return record.name.split('/').at(-1);
}

export function moneyInSen(input) {
  if (!/^\d+(\.\d{1,2})?$/.test(input)) throw new Error('Masukkan amaun RM yang sah.');
  const sen = Math.round(Number(input) * 100);
  if (!Number.isSafeInteger(sen) || sen > 10000000) throw new Error('Amaun melebihi had.');
  return sen;
}

async function firestore(session, path, body) {
  const response = await fetch(firestoreRoot + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + session.idToken, ...(body && { 'Content-Type': 'application/json' }) },
    cache: 'no-store',
    body: body && JSON.stringify(body)
  });
  if (response.status === 404 && !body) return null;
  if (response.status === 401) throw new Error('Sesi tamat. Log masuk semula.');
  if (response.status === 403) throw new Error('Akses Super Admin ditolak.');
  if ([400, 409, 412].includes(response.status)) throw new Error('Rekod tidak sah, bertindih atau telah berubah. Muat semula dan cuba lagi.');
  if (!response.ok) throw new Error('Rekod gagal diproses oleh Firebase.');
  return response.json();
}

export async function isPlatformAdmin(session) {
  const record = await firestore(session, '/platformAdmins/' + session.uid);
  return record?.fields?.active?.booleanValue === true;
}

export async function listPlatformRecords(session, collection) {
  const records = [];
  let nextPageToken;
  do {
    const params = new URLSearchParams({ pageSize: '100' });
    if (nextPageToken) params.set('pageToken', nextPageToken);
    const result = await firestore(session, '/' + collection + '?' + params);
    records.push(...(result?.documents ?? []));
    nextPageToken = result?.nextPageToken;
  } while (nextPageToken);
  return records;
}

function platformWrite(session, path, fields, previous) {
  const root = firestoreRoot.split('/v1/')[1];
  return {
    update: { name: root + '/' + path, fields: { ...fields, updatedBy: string(session.uid) } },
    updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
    currentDocument: previous ? { updateTime: previous.updateTime } : { exists: false }
  };
}

export function savePlatformRecord(session, path, fields, previous) {
  return firestore(session, ':commit', { writes: [platformWrite(session, path, fields, previous)] });
}

export function provisionCompany(session, { id, name, ownerUid, ownerName }) {
  return firestore(session, ':commit', { writes: [
    platformWrite(session, 'companies/' + id, {
      name: string(name), ownerUid: string(ownerUid), workspaceEnabled: { booleanValue: true }
    }),
    platformWrite(session, 'companies/' + id + '/members/' + ownerUid, {
      displayName: string(ownerName), role: string('owner'), active: { booleanValue: true }
    })
  ] });
}

export function simulateInvoicePayment(session, invoice, paidOn) {
  const companyId = invoice.fields.companyId.stringValue;
  if (companyId !== 'sherwanis-simulasi') throw new Error('Bayaran simulasi hanya tersedia untuk Sherwanis Simulasi.');
  const invoiceId = recordId(invoice);
  const reference = 'INV-' + invoiceId.toUpperCase();
  const { amountSen, dueOn, planName } = invoice.fields;
  return firestore(session, ':commit', { writes: [
    platformWrite(session, 'salesInvoices/' + invoiceId, {
      companyId: string(companyId), amountSen, dueOn, planName, status: string('paid'), paidOn: string(paidOn)
    }, invoice),
    platformWrite(session, 'salesPayments/' + companyId + '__' + reference, {
      companyId: string(companyId), reference: string(reference), amountSen, paidOn: string(paidOn)
    })
  ] });
}
