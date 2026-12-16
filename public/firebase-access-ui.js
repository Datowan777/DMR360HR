import { readCompany, signInUat } from './firebase-access.js';

const signIn = document.querySelector('#sign-in');
const signInButton = signIn.querySelector('button');
const section = document.querySelector('#company-access');
const lookup = document.querySelector('#lookup');
const lookupButton = lookup.querySelector('button');
const notice = document.querySelector('#notice');
let idToken;
let apiKey;

try {
  const config = await fetch('/firebase-uat-config.json', { cache: 'no-store' });
  if (!config.ok) throw new Error('Configuration unavailable');
  ({ apiKey } = await config.json());
  if (!apiKey) throw new Error('Configuration unavailable');
  signInButton.disabled = false;
  notice.textContent = '';
} catch {
  notice.textContent = 'Akses Firebase belum diaktifkan pada binaan ini.';
}

signIn.addEventListener('submit', async event => {
  event.preventDefault();
  signInButton.disabled = true;
  const { email, password } = Object.fromEntries(new FormData(signIn));
  signIn.reset();
  try {
    idToken = await signInUat(apiKey, email, password);
    signIn.style.display = 'none';
    section.hidden = false;
    lookup.elements.company.focus();
    notice.textContent = 'Log masuk berjaya. Masukkan ID syarikat.';
  } catch (error) {
    notice.textContent = error.message;
  } finally {
    signInButton.disabled = false;
  }
});

lookup.addEventListener('submit', async event => {
  event.preventDefault();
  const session = idToken;
  if (!session) return;
  lookupButton.disabled = true;
  notice.textContent = 'Menyemak akses.';
  try {
    const result = await readCompany(lookup.elements.company.value.trim(), session);
    if (idToken === session) notice.textContent = result.allowed ? 'Akses dibenarkan: ' + result.name : 'Akses ditolak oleh Firestore.';
  } catch (error) {
    if (idToken === session) notice.textContent = error.message;
  } finally {
    lookupButton.disabled = false;
  }
});

document.querySelector('#sign-out').addEventListener('click', () => {
  idToken = undefined;
  section.hidden = true;
  lookup.reset();
  signIn.style.display = '';
  signIn.elements.email.focus();
  notice.textContent = 'Log keluar.';
});
