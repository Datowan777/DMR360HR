import { firestoreRoot } from './firebase-access.js';

const documents = () => firestoreRoot.split('/v1/')[1];
const companyPath = company => {
  if (!/^[a-z0-9-]{1,60}$/.test(company)) throw new Error('ID syarikat tidak sah.');
  return 'companies/' + company;
};

async function firestore(path, token, body) {
  const response = await fetch(firestoreRoot + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, ...(body && { 'Content-Type': 'application/json' }) },
    cache: 'no-store',
    body: body ? JSON.stringify(body) : undefined
  });
  if (response.status === 404 && !body) return null;
  if (response.status === 401) throw new Error('Sesi tamat. Log masuk semula.');
  if (response.status === 403) throw new Error('Akses ditolak oleh Firebase.');
  if ([400, 409, 412].includes(response.status)) throw new Error('Rekod berubah atau tidak sah. Muat semula dan cuba lagi.');
  if (!response.ok) throw new Error('Firebase tidak dapat memproses rekod.');
  return response.json();
}

const get = (path, session) => firestore('/' + path, session.idToken);
const attendancePath = (company, session) => companyPath(company) + '/attendance/' + session.uid;
const requestsPath = (company, uid) => companyPath(company) + '/staffRequests/' + uid + '/entries';

function write(path, fields, timeField, currentDocument, updateMask) {
  return {
    update: { name: documents() + '/' + path, fields },
    ...(timeField && { updateTransforms: [{ fieldPath: timeField, setToServerValue: 'REQUEST_TIME' }] }),
    currentDocument,
    ...(updateMask && { updateMask: { fieldPaths: updateMask } })
  };
}

const commit = (session, writes) => firestore(':commit', session.idToken, { writes });
const value = stringValue => ({ stringValue });

export async function getMembership(company, session) {
  try {
    const record = await get(companyPath(company) + '/members/' + session.uid, session);
    return record?.fields?.active?.booleanValue === true ? record.fields.role?.stringValue ?? 'member' : null;
  } catch (error) {
    if (error.message === 'Akses ditolak oleh Firebase.') return null;
    throw error;
  }
}

function query(parent, session, collectionId, { fields, sort, limit = 30, after } = {}) {
  const orderBy = sort ? [{ field: { fieldPath: sort }, direction: 'DESCENDING' }, { field: { fieldPath: '__name__' }, direction: 'DESCENDING' }] : undefined;
  return firestore('/' + parent + ':runQuery', session.idToken, {
    structuredQuery: {
      from: [{ collectionId }],
      ...(fields && { select: { fields: fields.map(fieldPath => ({ fieldPath })) } }),
      orderBy,
      ...(after && { startAt: { before: false, values: [after.fields[sort], { referenceValue: after.name }] } }),
      limit
    }
  }).then(rows => (rows ?? []).flatMap(row => row.document ? [row.document] : []));
}

export async function readAttendance(company, session) {
  const path = attendancePath(company, session);
  const [state, shifts] = await Promise.all([
    get(path, session),
    query(path, session, 'shifts', { fields: ['clockInAt', 'clockOutAt'], sort: 'clockInAt', limit: 10 })
  ]);
  return { state, shifts };
}

export async function recordAttendance(company, session, state, photo) {
  const path = attendancePath(company, session);
  const clockedIn = state?.fields?.clockedIn?.booleanValue === true;
  const shiftId = clockedIn ? state.fields.shiftId.stringValue : crypto.randomUUID();
  const photoFields = clockedIn ? { clockOutSelfie: { bytesValue: photo } } : { clockInSelfie: { bytesValue: photo } };
  await commit(session, [
    write(path, { clockedIn: { booleanValue: !clockedIn }, shiftId: value(shiftId) }, null,
      state ? { updateTime: state.updateTime } : { exists: false }),
    write(path + '/shifts/' + shiftId, photoFields, clockedIn ? 'clockOutAt' : 'clockInAt',
      { exists: clockedIn }, clockedIn ? ['clockOutSelfie'] : undefined)
  ]);
}

export async function countClockedIn(company, session) {
  const rows = await firestore('/' + companyPath(company) + ':runAggregationQuery', session.idToken, {
    structuredAggregationQuery: {
      structuredQuery: {
        from: [{ collectionId: 'attendance' }],
        where: { fieldFilter: { field: { fieldPath: 'clockedIn' }, op: 'EQUAL', value: { booleanValue: true } } }
      },
      aggregations: [{ alias: 'clockedIn', count: {} }]
    }
  });
  return Number(rows.find(row => row.result)?.result.aggregateFields.clockedIn.integerValue ?? 0);
}

export function getAttendanceState(company, session, uid) {
  return get(companyPath(company) + '/attendance/' + uid, session);
}

export function getShift(company, session, uid, shiftId) {
  return get(companyPath(company) + '/attendance/' + uid + '/shifts/' + shiftId, session);
}

export async function submitRequest(company, session, { kind, detail, date, endDate, amountSen, minutes }) {
  await commit(session, [write(requestsPath(company, session.uid) + '/' + crypto.randomUUID(), {
    kind: value(kind), detail: value(detail), date: value(date), endDate: value(endDate),
    amountSen: integer(amountSen), status: value('Menunggu'),
    ...(kind === 'ot' && { minutes: integer(minutes) })
  }, 'submittedAt', { exists: false })]);
}

export function listRequests(company, session, uid, after) {
  const path = requestsPath(company, uid);
  return query(path.slice(0, -'/entries'.length), session, 'entries', { sort: 'submittedAt', after });
}

export async function reviewRequest(session, record, decision) {
  const path = record.name.slice(documents().length + 1);
  await commit(session, [write(path, { status: value(decision) }, 'reviewedAt',
    { updateTime: record.updateTime }, ['status'])]);
}

async function listCompanyCollection(company, session, collection) {
  const records = [];
  let nextPageToken;
  do {
    const params = new URLSearchParams({ pageSize: '100' });
    if (nextPageToken) params.set('pageToken', nextPageToken);
    const page = await get(companyPath(company) + '/' + collection + '?' + params, session);
    records.push(...(page?.documents ?? []));
    nextPageToken = page?.nextPageToken;
  } while (nextPageToken);
  return records;
}

export const listMembers = (company, session) => listCompanyCollection(company, session, 'members');
export const listEmployeeInvites = (company, session) => listCompanyCollection(company, session, 'employeeInvites');

const employeeProfileKeys = ['displayName', 'staffNumber', 'jobTitle', 'department'];

function invitationPath(company, email) {
  const normalized = email.trim().toLowerCase();
  if (normalized.length > 254 || !/^[a-z0-9._+%-]+@[a-z0-9.-]+[.][a-z]+$/.test(normalized)) {
    throw new Error('Masukkan e-mel pekerja yang sah.');
  }
  return companyPath(company) + '/employeeInvites/' + normalized;
}

export function saveEmployeeInvite(company, session, email, profile, previous) {
  const fields = Object.fromEntries(employeeProfileKeys.map(key => [key, value(profile[key])]));
  return commit(session, [write(invitationPath(company, email), { ...fields, updatedBy: value(session.uid),
    ...(profile.baseSalarySen === undefined ? {} : { baseSalarySen: integer(profile.baseSalarySen), direct: { booleanValue: true } }) },
    'updatedAt', previous ? { updateTime: previous.updateTime } : { exists: false })]);
}

export function activateRegisteredEmployee(company, session, uid, email, profile) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid)) throw new Error('Akaun pekerja tidak sah.');
  const path = invitationPath(company, email);
  const fields = Object.fromEntries(employeeProfileKeys.map(key => [key, value(profile[key])]));
  return commit(session, [
    write(companyPath(company) + '/members/' + uid, {
      ...fields, email: value(email.trim().toLowerCase()), role: value('employee'),
      active: { booleanValue: true }, baseSalarySen: integer(profile.baseSalarySen), updatedBy: value(session.uid)
    }, 'updatedAt', { exists: false }),
    { delete: documents() + '/' + path, currentDocument: { exists: true } }
  ]);
}

export function cancelEmployeeInvite(company, session, email, invite) {
  return commit(session, [{ delete: documents() + '/' + invitationPath(company, email),
    currentDocument: { updateTime: invite.updateTime } }]);
}

export async function acceptEmployeeInvite(company, session, email) {
  const path = invitationPath(company, email);
  const invite = await get(path.split('/').map(encodeURIComponent).join('/'), session);
  if (!invite) return false;
  if (!invite.fields.direct?.booleanValue && Date.parse(invite.fields.updatedAt.timestampValue) + 7 * 86400000 <= Date.now()) {
    throw new Error('Jemputan tamat tempoh. Minta HR buat jemputan baharu.');
  }
  const profile = Object.fromEntries(employeeProfileKeys.map(key => [key, invite.fields[key]]));
  await commit(session, [
    write(companyPath(company) + '/members/' + session.uid, {
      ...profile, ...(invite.fields.baseSalarySen && { baseSalarySen: invite.fields.baseSalarySen }), role: value('employee'), active: { booleanValue: true },
      email: value(email.trim().toLowerCase()), updatedBy: value(session.uid)
    }, 'updatedAt', { exists: false }),
    { delete: documents() + '/' + path, currentDocument: { updateTime: invite.updateTime } }
  ]);
  return true;
}

export function saveEmployeeProfile(company, session, uid, profile, previous) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid) || !previous) throw new Error('Pilih rekod pekerja yang sedia ada.');
  const fields = {
    ...Object.fromEntries(employeeProfileKeys.map(key => [key, value(profile[key])])),
    role: value('employee'), active: { booleanValue: profile.active }, updatedBy: value(session.uid),
    ...(previous.fields.email && { email: previous.fields.email }),
    ...(profile.baseSalarySen !== undefined && { baseSalarySen: integer(profile.baseSalarySen) })
  };
  return commit(session, [write(companyPath(company) + '/members/' + uid, fields, 'updatedAt', { updateTime: previous.updateTime })]);
}

const integer = number => ({ integerValue: String(number) });
const workspacePath = (company, uid) => companyPath(company) + '/staffWorkspace/' + uid;

export async function listWorkspace(company, session, uid, collection, { includeHistory = false } = {}) {
  const path = workspacePath(company, uid);
  const sort = collection === 'tasks' ? 'createdAt' : 'period';
  const limit = 30;
  const records = [];
  let page;
  do {
    page = await query(path, session, collection, { sort, limit, after: records.at(-1) });
    records.push(...page);
  } while (includeHistory && page.length === limit);
  return records;
}

export function listScheduledShifts(company, session, uid) {
  return query(workspacePath(company, uid), session, 'schedules', { sort: 'date' });
}

export function saveScheduledShift(company, session, uid, { date, start, end, note, previous }) {
  if (start >= end) throw new Error('Waktu tamat mesti selepas waktu mula pada hari yang sama.');
  const path = workspacePath(company, uid) + '/schedules/' + date;
  return commit(session, [write(path, { date: value(date), start: value(start), end: value(end), note: value(note) },
    'updatedAt', previous ? { updateTime: previous.updateTime } : { exists: false })]);
}

export function createTask(company, session, uid, { title, date }) {
  const path = workspacePath(company, uid) + '/tasks/' + crypto.randomUUID();
  return commit(session, [write(path, { title: value(title), date: value(date), status: value('Baharu') },
    'createdAt', { exists: false })]);
}

export function advanceTask(session, record, evidence) {
  const status = evidence ? 'Siap' : 'Diterima';
  const fields = { status: value(status), ...(evidence && { evidence: value(evidence) }) };
  return commit(session, [write(record.name.slice(documents().length + 1), fields, 'updatedAt',
    { updateTime: record.updateTime }, Object.keys(fields))]);
}

export function createKpi(company, session, uid, { title, period, target, actual }) {
  const path = workspacePath(company, uid) + '/kpis/' + crypto.randomUUID();
  const fields = { title: value(title), period: value(period), target: integer(target), actual: integer(actual) };
  return commit(session, [write(path, fields, 'createdAt', { exists: false })]);
}

export function updateKpi(session, record, actual) {
  return commit(session, [write(record.name.slice(documents().length + 1), { actual: integer(actual) },
    null, { updateTime: record.updateTime }, ['actual'])]);
}

export function publishSlip(company, session, uid, { period, ...amounts }) {
  const path = workspacePath(company, uid) + '/slips/' + period;
  return commit(session, [write(path, { period: value(period), ...Object.fromEntries(Object.entries(amounts).map(([key, amount]) => [key, integer(amount)])) },
    'createdAt', { exists: false })]);
}
