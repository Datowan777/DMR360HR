import { configureFirebase, isEmailVerified, signInUat } from './firebase-access.js';
import {
  featureArray, features, integer, isPlatformAdmin, listPlatformRecords,
  moneyInSen, provisionCompany, recordId, savePlatformRecord, simulateInvoicePayment, string, timestamp
} from './platform-data.js';

const ui = id => document.getElementById(id);
const login = ui('admin-login');
const workspace = ui('admin-console');
const planForm = ui('plan-form');
const subscriptionForm = ui('subscription-form');
const paymentForm = ui('payment-form');
const invoiceForm = ui('invoice-form');
const notice = message => { ui('admin-notice').textContent = message; };
const money = new Intl.NumberFormat('ms-MY', { style: 'currency', currency: 'MYR' });
const formatSen = sen => money.format(Number(sen) / 100);
const cycles = { monthly: 'Bulanan', annual: 'Tahunan' };
const statuses = { draft: 'Draf', active: 'Aktif', archived: 'Arkib', trial: 'Percubaan', suspended: 'Digantung', expired: 'Tamat' };
const companyFilter = ui('overview-company');
const navButtons = [...document.querySelectorAll('[data-admin-view]')];
const dateFormat = new Intl.DateTimeFormat('ms-MY', { dateStyle: 'medium', timeZone: 'Asia/Kuala_Lumpur' });
let session;
let apiKey;
let data;

for (const [id, label] of Object.entries(features)) {
  const item = document.createElement('label');
  const check = document.createElement('input');
  Object.assign(check, { type: 'checkbox', name: 'features', value: id });
  item.append(check, document.createTextNode(label));
  ui('plan-features').append(item);
}

function setOptions(select, items, placeholder) {
  const current = select.value;
  select.replaceChildren(new Option(placeholder, ''), ...items.map(([id, text]) => new Option(text, id)));
  if (items.some(([id]) => id === current)) select.value = current;
}

function list(id, items) {
  ui(id).replaceChildren(...(items.length ? items : ['Tiada rekod.']).map(text => {
    const row = document.createElement('li');
    row.textContent = text;
    return row;
  }));
}

function showView(view) {
  for (const button of navButtons) {
    const current = button.dataset.adminView === view;
    button.setAttribute('aria-pressed', String(current));
    ui('admin-' + button.dataset.adminView).hidden = !current;
  }
  if (view === 'overview') renderOverview();
}

for (const button of navButtons) button.onclick = () => showView(button.dataset.adminView);
companyFilter.onchange = renderOverview;

function selectCompanyEditor(view, form) {
  form.elements.company.value = companyFilter.value;
  form.elements.company.dispatchEvent(new Event('change'));
  showView(view);
  form.elements.company.focus();
}

ui('edit-company-subscription').onclick = () => selectCompanyEditor('subscriptions', subscriptionForm);
ui('record-company-payment').onclick = () => selectCompanyEditor('payments', paymentForm);

function renderOverview() {
  const company = companyFilter.value;
  ui('overview-company-details').hidden = !company;
  if (!company || !data) return;

  const subscription = data.subscriptions.find(row => recordId(row) === company)?.fields;
  const end = Date.parse(subscription?.endAt.timestampValue);
  let status = subscription?.status.stringValue;
  if (['trial', 'active'].includes(status) && end <= Date.now()) status = 'expired';
  const active = ['trial', 'active'].includes(status) && end > Date.now();
  const warning = ui('subscription-warning');
  warning.textContent = {
    expired: 'Langganan telah tamat. Semak tarikh tamat dalam Urus langganan.',
    suspended: 'Langganan digantung. Semak status dalam Urus langganan.'
  }[status] ?? '';
  warning.hidden = !warning.textContent;

  const statusLabel = ui('overview-status');
  statusLabel.textContent = statuses[status] ?? 'Belum berlanggan';
  statusLabel.dataset.inactive = String(!active);
  ui('overview-plan').textContent = subscription?.planName.stringValue ?? '—';
  ui('overview-price').textContent = subscription ? formatSen(subscription.priceSen.integerValue) : '—';
  ui('overview-cycle').textContent = cycles[subscription?.cycle.stringValue] ?? '—';
  ui('overview-end').textContent = Number.isFinite(end) ? dateFormat.format(end - 1) : '—';

  const included = new Set(subscription?.features.arrayValue.values?.map(value => value.stringValue));
  ui('overview-features').replaceChildren(...Object.entries(features).map(([id, label]) => {
    const item = document.createElement('li');
    const badge = document.createElement('span');
    const enabled = included.has(id) && active;
    badge.className = enabled ? 'pill' : 'pill unavailable';
    badge.textContent = enabled ? 'Aktif' : included.has(id) ? 'Akses terhad' : subscription ? 'Tiada dalam pakej' : 'Belum ditetapkan';
    item.append(label, badge);
    return item;
  }));

  renderInvoices(company, subscription);
  const payments = data.payments.map(row => row.fields).filter(row => row.companyId.stringValue === company)
    .sort((left, right) => right.paidOn.stringValue.localeCompare(left.paidOn.stringValue));
  const total = payments.reduce((sum, row) => sum + Number(row.amountSen.integerValue), 0);
  ui('overview-total').textContent = formatSen(total);
  ui('overview-no-payments').hidden = payments.length > 0;
  ui('overview-payment-table').hidden = !payments.length;
  ui('overview-payments').replaceChildren(...payments.map(row => {
    const payment = document.createElement('tr');
    const date = Date.parse(row.paidOn.stringValue + 'T00:00:00+08:00');
    for (const value of [Number.isFinite(date) ? dateFormat.format(date) : row.paidOn.stringValue,
      row.reference.stringValue, formatSen(row.amountSen.integerValue)]) {
      payment.insertCell().textContent = value;
    }
    return payment;
  }));
}

function renderInvoices(company, subscription) {
  const available = Boolean(data.invoices) && Number(subscription?.priceSen.integerValue) > 0;
  invoiceForm.hidden = !available;
  const hint = ui('invoice-hint');
  ui('company-invoices').replaceChildren();
  if (!data.invoices) {
    hint.textContent = 'Akses invois Firebase belum tersedia.';
    return;
  }
  hint.textContent = available ? '' : 'Pilih langganan berbayar sebelum mencipta invois.';
  const invoices = data.invoices.filter(row => row.fields.companyId.stringValue === company)
    .sort((a, b) => b.fields.dueOn.stringValue.localeCompare(a.fields.dueOn.stringValue));
  ui('company-invoices').replaceChildren(...invoices.map(row => {
    const f = row.fields;
    const paid = f.status.stringValue === 'paid';
    const column = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = [
      'INV-' + recordId(row), f.planName.stringValue, formatSen(f.amountSen.integerValue),
      'Tarikh akhir ' + f.dueOn.stringValue, paid ? 'Dibayar (simulasi)' : 'Belum dibayar'
    ].join(' · ');
    column.append(label);
    if (!paid) {
      const action = document.createElement('button');
      action.type = 'button';
      action.textContent = 'Bayar Sekarang (simulasi)';
      if (company === 'sherwanis-simulasi') {
        action.onclick = async () => {
          const account = session;
          action.disabled = true;
          try {
            const paidOn = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kuala_Lumpur' }).format(new Date());
            await simulateInvoicePayment(account, row, paidOn);
            await refresh(account);
            if (account === session) notice('Bayaran simulasi direkodkan.');
          } catch (error) {
            if (account === session) notice(error.message);
          } finally { action.disabled = false; }
        };
        column.append(action);
      } else {
        const offline = document.createElement('p');
        offline.textContent = 'Saluran bayaran dalam talian belum disambungkan.';
        column.append(offline);
      }
    }
    return column;
  }));
  if (!invoices.length) list('company-invoices', []);
}

async function refresh(account) {
  const [companies, plans, subscriptions, payments, invoices] = await Promise.all(
    ['companies', 'salesPlans', 'salesSubscriptions', 'salesPayments', 'salesInvoices'].map(name => {
      const records = listPlatformRecords(account, name);
      return name === 'salesInvoices' ? records.catch(() => null) : records;
    })
  );
  if (account !== session) return;
  data = { plans, subscriptions, payments, invoices };
  const companyNames = new Map(companies.map(row => [recordId(row), row.fields.name?.stringValue ?? recordId(row)]));
  setOptions(companyFilter, [...companyNames], 'Pilih syarikat');
  if (!companyFilter.value && companies.length === 1) companyFilter.value = recordId(companies[0]);
  renderOverview();
  setOptions(planForm.elements.existing, plans.map(row => [recordId(row), row.fields.name.stringValue]), 'Pakej baharu');
  setOptions(subscriptionForm.elements.company, [...companyNames], 'Pilih syarikat');
  setOptions(paymentForm.elements.company, [...companyNames], 'Pilih syarikat');
  setSubscriptionPlanOptions();
  list('plans', plans.map(({ fields: f }) => [
    f.name.stringValue, formatSen(f.priceSen.integerValue), cycles[f.cycle.stringValue], statuses[f.status.stringValue],
    f.features.arrayValue.values?.map(item => features[item.stringValue]).join(', ') || 'Tiada ciri'
  ].join(' · ')));
  list('subscriptions', subscriptions.map(row => {
    const f = row.fields;
    return [companyNames.get(recordId(row)) ?? recordId(row), f.planName.stringValue,
      statuses[f.status.stringValue], f.endAt.timestampValue.slice(0, 10)].join(' · ');
  }));
  list('payments', payments.map(({ fields: f }) => [
    companyNames.get(f.companyId.stringValue) ?? f.companyId.stringValue, f.reference.stringValue,
    formatSen(f.amountSen.integerValue), f.paidOn.stringValue
  ].join(' · ')));
}

function loadPlan() {
  const f = data?.plans.find(row => recordId(row) === planForm.elements.existing.value)?.fields;
  planForm.elements.name.value = f?.name.stringValue ?? '';
  planForm.elements.price.value = f ? Number(f.priceSen.integerValue) / 100 : '';
  planForm.elements.cycle.value = f?.cycle.stringValue ?? 'monthly';
  planForm.elements.status.value = f?.status.stringValue ?? 'draft';
  const enabled = new Set(f?.features.arrayValue.values?.map(item => item.stringValue));
  for (const check of planForm.querySelectorAll('input[name="features"]')) check.checked = enabled.has(check.value);
}
planForm.elements.existing.onchange = loadPlan;

function setSubscriptionPlanOptions() {
  const existing = data?.subscriptions.find(row => recordId(row) === subscriptionForm.elements.company.value)?.fields;
  const choices = new Map((data?.plans ?? []).filter(row => row.fields.status.stringValue === 'active')
    .map(row => [recordId(row), row.fields.name.stringValue]));
  if (existing && !choices.has(existing.planId.stringValue)) {
    choices.set(existing.planId.stringValue, existing.planName.stringValue + ' (langganan sedia ada)');
  }
  setOptions(subscriptionForm.elements.plan, [...choices], 'Pilih pakej');
}

subscriptionForm.elements.company.onchange = () => {
  setSubscriptionPlanOptions();
  const f = data?.subscriptions.find(row => recordId(row) === subscriptionForm.elements.company.value)?.fields;
  subscriptionForm.elements.plan.value = f?.planId.stringValue ?? '';
  subscriptionForm.elements.status.value = f?.status.stringValue ?? 'trial';
  subscriptionForm.elements.end.value = f ? new Date(Date.parse(f.endAt.timestampValue) + 8 * 3600000 - 1).toISOString().slice(0, 10) : '';
};

function handleSubmit(form, save) {
  form.onsubmit = async event => {
    event.preventDefault();
    const account = session;
    if (!account || !data) return;
    const button = form.querySelector('button[type="submit"], button');
    button.disabled = true;
    try {
      await save(account, new FormData(form));
      if (account === session) {
        notice('Rekod disimpan.');
        await refresh(account);
      }
    } catch (error) {
      if (account === session) notice(error.message);
    } finally {
      button.disabled = false;
    }
  };
}

const companyForm = ui('company-form');
handleSubmit(companyForm, async (account, input) => {
  const name = input.get('companyName').trim();
  const ownerName = input.get('ownerName').trim();
  if (!name || !ownerName) throw new Error('Masukkan nama syarikat dan nama Admin Syarikat.');
  await provisionCompany(account, {
    id: input.get('companyId'), name, ownerUid: input.get('ownerUid'), ownerName
  });
  if (account === session) companyForm.reset();
});

handleSubmit(invoiceForm, async (account, input) => {
  const companyId = companyFilter.value;
  const subscription = data.subscriptions.find(row => recordId(row) === companyId)?.fields;
  if (!(Number(subscription?.priceSen.integerValue) > 0)) throw new Error('Pilih langganan berbayar.');
  await savePlatformRecord(account, 'salesInvoices/' + crypto.randomUUID().toUpperCase(), {
    companyId: string(companyId), amountSen: subscription.priceSen, planName: subscription.planName,
    dueOn: string(input.get('due')), status: string('unpaid')
  });
  if (account === session) invoiceForm.reset();
});

handleSubmit(planForm, (account, input) => {
  const previous = data.plans.find(row => recordId(row) === input.get('existing'));
  const name = input.get('name').trim();
  if (!name) throw new Error('Masukkan nama pakej.');
  return savePlatformRecord(account, 'salesPlans/' + (previous ? recordId(previous) : crypto.randomUUID()), {
    name: string(name), priceSen: integer(moneyInSen(input.get('price'))), cycle: string(input.get('cycle')),
    status: string(input.get('status')), features: featureArray(input.getAll('features'))
  }, previous);
});

handleSubmit(subscriptionForm, (account, input) => {
  const company = input.get('company');
  const previous = data.subscriptions.find(row => recordId(row) === company);
  const planId = input.get('plan');
  const existing = previous?.fields.planId.stringValue === planId ? previous.fields : null;
  const plan = existing ?? data.plans.find(row => recordId(row) === planId && row.fields.status.stringValue === 'active')?.fields;
  if (!plan) throw new Error('Pilih pakej aktif.');
  const end = new Date(Date.parse(input.get('end') + 'T00:00:00+08:00') + 86400000).toISOString();
  return savePlatformRecord(account, 'salesSubscriptions/' + company, {
    planId: string(planId), planName: existing ? existing.planName : plan.name, priceSen: plan.priceSen, cycle: plan.cycle,
    features: plan.features, status: string(input.get('status')), endAt: timestamp(end)
  }, previous);
});

handleSubmit(paymentForm, async (account, input) => {
  const companyId = input.get('company');
  const reference = input.get('reference').toUpperCase();
  await savePlatformRecord(account, 'salesPayments/' + companyId + '__' + reference, {
    companyId: string(companyId), reference: string(reference), amountSen: integer(moneyInSen(input.get('amount'))),
    paidOn: string(input.get('date'))
  });
  if (account === session) paymentForm.reset();
});

login.onsubmit = async event => {
  event.preventDefault();
  const button = login.querySelector('button');
  button.disabled = true;
  const input = new FormData(login);
  login.reset();
  try {
    const account = await signInUat(apiKey, input.get('email'), input.get('password'));
    if (!(await isEmailVerified(apiKey, account))) throw new Error('Sahkan emel melalui dashboard DMR HR dahulu.');
    if (!(await isPlatformAdmin(account))) throw new Error('Akaun ini tiada akses Super Admin.');
    session = account;
    await refresh(account);
    login.hidden = true;
    workspace.hidden = false;
    notice('');
  } catch (error) {
    session = undefined;
    notice(error.message);
  } finally {
    button.disabled = false;
  }
};

ui('admin-refresh').onclick = () => {
  const account = session;
  if (account) refresh(account).catch(error => { if (account === session) notice(error.message); });
};
ui('admin-logout').onclick = () => location.reload();

try {
  const response = await fetch('/firebase-uat-config.json', { cache: 'no-store' });
  if (!response.ok) throw new Error('Konfigurasi Firebase tidak tersedia.');
  const config = await response.json();
  if (!configureFirebase(config.projectId).production || !config.apiKey) throw new Error('Panel ini memerlukan Firebase Production.');
  apiKey = config.apiKey;
  login.querySelector('button').disabled = false;
} catch (error) {
  notice(error.message);
}
