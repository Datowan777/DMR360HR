import assert from 'node:assert/strict';
import test from 'node:test';
import { configureFirebase, hasUatOwnerRole, readCompany, sendPasswordReset, signInUat } from '../public/firebase-access.js';

test('company read uses Firebase authentication and handles a Firestore denial', async () => {
  const allowed = await readCompany('meridian-uat', 'test-token', async (url, options) => {
    assert.match(url, /dmr360-hr-uat\/databases\/\(default\)\/documents\/companies\/meridian-uat$/);
    assert.equal(options.headers.Authorization, 'Bearer test-token');
    return Response.json({ fields: { name: { stringValue: 'Meridian UAT' } } });
  });
  assert.deepEqual(allowed, { allowed: true, name: 'Meridian UAT' });
  assert.deepEqual(await readCompany('nusa-uat', 'test-token', async () => new Response(null, { status: 403 })), { allowed: false });
  await assert.rejects(readCompany('../other', 'test-token', () => assert.fail('Invalid path was requested')), /ID syarikat/);
});

test('sign-in returns the ID token and UID to the session UI', async () => {
  const token = await signInUat('test-key', 'uat@example.test', 'test-password', async (url, options) => {
    assert.match(url, /accounts:signInWithPassword\?key=test-key$/);
    assert.equal(JSON.parse(options.body).returnSecureToken, true);
    return Response.json({ idToken: 'test-token', localId: 'test-uid', refreshToken: 'ignored' });
  });
  assert.deepEqual(token, { idToken: 'test-token', uid: 'test-uid' });
});

test('owner role is read from the authenticated Firestore record', async () => {
  assert.equal(await hasUatOwnerRole('test-uid', 'test-token', async (url, options) => {
    assert.match(url, /documents\/uatOwners\/test-uid$/);
    assert.equal(options.headers.Authorization, 'Bearer test-token');
    return new Response('{}', { status: 200 });
  }), true);
  assert.equal(await hasUatOwnerRole('test-uid', 'test-token', async () => new Response(null, { status: 403 })), false);
  assert.equal(await hasUatOwnerRole('../other', 'test-token', () => assert.fail()), false);
});

test('production resolves Sherwanis against the production project and rejects unknown projects', async () => {
  try {
    const environment = configureFirebase('dmr360-hr-production');
    assert.equal(environment.production, true);
    assert.deepEqual(Object.keys(environment.companies), ['sherwanis-trading-industries', 'sherwanis-simulasi']);
    const company = await readCompany('sherwanis-trading-industries', 'test-token', async url => {
      assert.match(url, /dmr360-hr-production/);
      return Response.json({ fields: { name: { stringValue: 'Sherwanis' } } });
    });
    assert.equal(company.name, 'Sherwanis');
    assert.throws(() => configureFirebase('unknown'), /tidak disokong/);
  } finally {
    configureFirebase();
  }
});

test('password reset requests Firebase without disclosing whether an account exists', async () => {
  await sendPasswordReset('test-key', 'employee@example.test', async (url, options) => {
    assert.match(url, /accounts:sendOobCode\?key=test-key$/);
    assert.deepEqual(JSON.parse(options.body), { requestType: 'PASSWORD_RESET', email: 'employee@example.test' });
    return Response.json({ error: { message: 'EMAIL_NOT_FOUND' } }, { status: 400 });
  });
  await assert.rejects(sendPasswordReset('test-key', 'employee@example.test',
    async () => Response.json({ error: { message: 'TOO_MANY_ATTEMPTS_TRY_LATER' } }, { status: 429 })), /belum dapat/);
});
