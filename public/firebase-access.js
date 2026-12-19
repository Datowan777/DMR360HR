const environments = {
  'dmr360-hr-uat': {
    production: false,
    companies: { 'meridian-uat': 'Meridian Niaga UAT', 'nusa-uat': 'Nusa Digital UAT' }
  },
  'dmr360-hr-production': {
    production: true,
    companies: {
      'sherwanis-trading-industries': 'Sherwanis Trading & Industries Sdn. Bhd.',
      'sherwanis-simulasi': 'Sherwanis · Data simulasi'
    }
  }
};

const endpoint = project => 'https://firestore.googleapis.com/v1/projects/' + project + '/databases/(default)/documents';
export let firestoreRoot = endpoint('dmr360-hr-uat');

export function configureFirebase(projectId = 'dmr360-hr-uat') {
  if (!Object.hasOwn(environments, projectId)) throw new Error('Projek Firebase tidak disokong.');
  firestoreRoot = endpoint(projectId);
  return environments[projectId];
}

const authRoot = 'https://identitytoolkit.googleapis.com/v1/accounts:';

function authRequest(operation, apiKey, body, request) {
  return request(authRoot + operation + '?key=' + encodeURIComponent(apiKey), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
}

export async function signInUat(apiKey, email, password, request = fetch) {
  const response = await authRequest('signInWithPassword', apiKey,
    { email, password, returnSecureToken: true }, request);
  if (!response.ok) {
    const failure = await response.json().catch(() => null);
    const code = failure?.error?.message?.split(' : ')[0];
    if (['INVALID_LOGIN_CREDENTIALS', 'INVALID_PASSWORD', 'EMAIL_NOT_FOUND'].includes(code)) {
      throw new Error('E-mel atau kata laluan tidak sepadan. Semak semula, atau tekan Tetapkan semula kata laluan.');
    }
    if (code === 'TOO_MANY_ATTEMPTS_TRY_LATER' || response.status === 429) {
      throw new Error('Terlalu banyak percubaan log masuk. Tunggu sebentar sebelum cuba lagi.');
    }
    throw new Error('Log masuk Firebase gagal. Cuba semula atau hubungi pentadbir jika masalah berterusan.');
  }
  const { idToken, localId } = await response.json();
  if (typeof idToken !== 'string' || !idToken || typeof localId !== 'string' || !localId) throw new Error('Sesi Firebase tidak sah.');
  return { idToken, uid: localId };
}

export async function registerEmployeeAccount(apiKey, email, password, request = fetch) {
  const response = await authRequest('signUp', apiKey, { email, password, returnSecureToken: true }, request);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (data.error?.message === 'EMAIL_EXISTS') {
      const error = new Error('E-mel ini sudah berdaftar. Log masuk atau tetapkan semula kata laluan.');
      error.code = 'EMAIL_EXISTS';
      throw error;
    }
    if (data.error?.message?.startsWith('WEAK_PASSWORD')) throw new Error('Kata laluan terlalu pendek atau tidak memenuhi syarat. Gunakan sekurang-kurangnya 8 aksara.');
    throw new Error('Akaun pekerja belum dapat didaftarkan. Cuba lagi.');
  }
  if (!data.idToken || !data.localId) throw new Error('Sesi Firebase tidak sah.');
  return { idToken: data.idToken, uid: data.localId };
}

export async function isEmailVerified(apiKey, session, request = fetch) {
  const response = await authRequest('lookup', apiKey, { idToken: session.idToken }, request);
  if (!response.ok) throw new Error('Pengesahan emel tidak dapat disemak.');
  const { users } = await response.json();
  return users?.[0]?.emailVerified === true;
}

export async function sendPasswordReset(apiKey, email, request = fetch) {
  const response = await authRequest('sendOobCode', apiKey, { requestType: 'PASSWORD_RESET', email }, request);
  if (response.ok) return;
  const body = await response.json().catch(() => null);
  if (body?.error?.message !== 'EMAIL_NOT_FOUND') {
    throw new Error('Tetapan semula kata laluan belum dapat diminta. Cuba sebentar lagi.');
  }
}

export async function sendVerificationEmail(apiKey, session, request = fetch) {
  const response = await authRequest('sendOobCode', apiKey,
    { requestType: 'VERIFY_EMAIL', idToken: session.idToken }, request);
  if (!response.ok) throw new Error('Firebase tidak dapat menghantar emel pengesahan.');
}

export async function readCompany(companyId, idToken, request = fetch) {
  if (!/^[a-z0-9-]{1,60}$/.test(companyId)) throw new Error('ID syarikat tidak sah.');
  const response = await request(firestoreRoot + '/companies/' + companyId, {
    headers: { Authorization: 'Bearer ' + idToken },
    cache: 'no-store'
  });
  if (response.status === 403) return { allowed: false };
  if (response.status === 401) throw new Error('Sesi tamat. Log masuk semula.');
  if (!response.ok) throw new Error('Firestore tidak dapat membaca rekod.');
  const document = await response.json();
  const name = document.fields?.name?.stringValue;
  if (typeof name !== 'string') throw new Error('Rekod syarikat tidak lengkap.');
  return { allowed: true, name };
}

export async function hasUatOwnerRole(uid, idToken, request = fetch) {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) return false;
  const response = await request(firestoreRoot + '/uatOwners/' + uid, {
    headers: { Authorization: 'Bearer ' + idToken },
    cache: 'no-store'
  });
  return response.ok;
}
