import assert from 'node:assert/strict';
import test from 'node:test';
import { readCompany, signInUat } from '../public/firebase-access.js';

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

test('sign-in returns only the Firebase ID token to the session UI', async () => {
  const token = await signInUat('test-key', 'uat@example.test', 'test-password', async (url, options) => {
    assert.match(url, /accounts:signInWithPassword\?key=test-key$/);
    assert.equal(JSON.parse(options.body).returnSecureToken, true);
    return Response.json({ idToken: 'test-token', refreshToken: 'ignored' });
  });
  assert.equal(token, 'test-token');
});
