'use strict';

/*
 * WardRx web client (vanilla JavaScript, no build step).
 *
 * Security note: the DOM is only ever built with textContent via the h()
 * helper below - never innerHTML - so patient names like
 * "<script>alert(1)</script>" are shown as text, not executed (SEC-7).
 *
 * Usability instrumentation: tasks are timed with startTask()/endTask() and
 * reported to POST /api/ux-events with the active UI variant (A or B).
 */

const state = {
  token: null,
  user: null,
  variant: 'A',
  drugs: [],
};

// ------------------------------------------------------------------ helpers

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
    else if (key === 'className') el.className = value;
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

const $main = () => document.getElementById('main');

function setView(...nodes) {
  const main = $main();
  main.replaceChildren(...nodes);
  main.focus();
}

function showStatus(kind, text, list = []) {
  const box = document.getElementById('status');
  box.replaceChildren(
    h('div', { className: `msg ${kind}` }, text, list.length ? h('ul', {}, list.map((x) => h('li', {}, x))) : null),
  );
}
const clearStatus = () => document.getElementById('status').replaceChildren();

class ApiError extends Error {
  constructor(status, body) {
    super((body && body.message) || `HTTP ${status}`);
    this.status = status;
    this.body = body || {};
  }
}

async function api(method, url, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const res = await fetch(`/api${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && state.token && url !== '/auth/login') {
    logoutLocal('Your session has expired. Please sign in again.');
    throw new ApiError(401, data);
  }
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

function errorDetails(err) {
  const d = err.body && err.body.details;
  if (!d) return [];
  if (Array.isArray(d)) return d;
  if (Array.isArray(d.violations)) return d.violations.map((v) => `${v.severity}: ${v.message}`);
  return [];
}

function showError(err) {
  showStatus('error', err.message, errorDetails(err));
}

// ------------------------------------------------- usability instrumentation

const tasks = {};
function startTask(name) {
  tasks[name] = { start: performance.now(), errors: 0, steps: [] };
}
/** I-3: marks a named moment inside a task (milliseconds since the task started). */
function taskStep(name, step) {
  const t = tasks[name];
  if (t && t.steps.length < 29) t.steps.push({ name: step, atMs: Math.round(performance.now() - t.start) });
}
function taskError(name) {
  if (tasks[name]) tasks[name].errors += 1;
  taskStep(name, 'error');
}
function endTask(name, success) {
  const t = tasks[name];
  if (!t) return;
  delete tasks[name];
  const durationMs = Math.round(performance.now() - t.start);
  const steps = t.steps.length ? [...t.steps, { name: 'done', atMs: durationMs }] : undefined;
  const payload = { variant: state.variant, task: name, durationMs, success, errorCount: t.errors, steps };
  api('POST', '/ux-events', payload).catch(() => {}); // telemetry must never break the UI
}

// ------------------------------------------------------------------- session

function saveSession() {
  try {
    sessionStorage.setItem('wardrx', JSON.stringify({ token: state.token, user: state.user }));
  } catch { /* storage unavailable */ }
}

function logoutLocal(message) {
  state.token = null;
  state.user = null;
  try { sessionStorage.removeItem('wardrx'); } catch { /* ignore */ }
  renderWhoami();
  renderLogin();
  if (message) showStatus('warn', message);
}

function renderWhoami() {
  const box = document.getElementById('whoami');
  if (!state.user) return box.replaceChildren();
  box.replaceChildren(
    h('span', {}, `${state.user.fullName} (${state.user.role})`),
    h('span', { className: 'badge', title: 'UI variant for usability study' }, `UI ${state.variant}`),
    h('button', { type: 'button', onclick: doLogout }, 'Sign out'),
  );
}

async function doLogout() {
  try { await api('POST', '/auth/logout'); } catch { /* ignore */ }
  logoutLocal();
}

function chooseVariant(serverDefault) {
  const fromUrl = new URLSearchParams(location.search).get('variant');
  if (fromUrl === 'A' || fromUrl === 'B') {
    try { sessionStorage.setItem('wardrx-variant', fromUrl); } catch { /* ignore */ }
    return fromUrl;
  }
  try {
    const stored = sessionStorage.getItem('wardrx-variant');
    if (stored === 'A' || stored === 'B') return stored;
  } catch { /* ignore */ }
  return serverDefault === 'B' ? 'B' : 'A';
}

// --------------------------------------------------------------------- login

function renderLogin() {
  startTask('login');
  const form = h(
    'form',
    { className: 'panel', 'aria-labelledby': 'login-title', onsubmit: onLogin },
    h('h2', { id: 'login-title' }, 'Sign in'),
    h('div', { className: 'grid' },
      h('div', {}, h('label', { for: 'username' }, 'Username'), h('input', { id: 'username', name: 'username', autocomplete: 'username', required: true })),
      h('div', {}, h('label', { for: 'password' }, 'Password'), h('input', { id: 'password', name: 'password', type: 'password', autocomplete: 'current-password', required: true })),
    ),
    h('p', {}, h('button', { type: 'submit' }, 'Sign in')),
  );
  setView(form);
}

async function onLogin(e) {
  e.preventDefault();
  const form = e.target;
  try {
    const res = await api('POST', '/auth/login', { username: form.username.value.trim(), password: form.password.value });
    state.token = res.token;
    state.user = res.user;
    const me = await api('GET', '/me');
    state.variant = chooseVariant(me.uiVariant);
    saveSession();
    endTask('login', true);
    clearStatus();
    renderWhoami();
    renderHome();
  } catch (err) {
    taskError('login');
    showError(err);
  }
}

function renderHome() {
  if (state.user.role === 'ADMIN') return renderAdmin();
  return renderPatients();
}

// ------------------------------------------------------------------ patients

async function renderPatients(search = '') {
  startTask('find_patient');
  let patients = [];
  try {
    patients = await api('GET', `/patients${search ? `?search=${encodeURIComponent(search)}` : ''}`);
  } catch (err) {
    return showError(err);
  }
  const searchForm = h('form', { className: 'row', role: 'search', onsubmit: (e) => { e.preventDefault(); renderPatients(e.target.q.value); } },
    h('div', {}, h('label', { for: 'q' }, 'Search patients by name'), h('input', { id: 'q', name: 'q', value: search })),
    h('button', { type: 'submit' }, 'Search'),
  );
  const table = h('table', {},
    h('caption', { className: 'muted' }, `${patients.length} patient(s)`),
    h('thead', {}, h('tr', {}, ['Name', 'Age', 'Weight', 'eGFR', 'Allergies', 'Ward'].map((c) => h('th', { scope: 'col' }, c)))),
    h('tbody', {}, patients.map((p) =>
      h('tr', { className: 'clickable' },
        h('td', {}, h('a', { href: `#patient-${p.id}`, onclick: (e) => { e.preventDefault(); endTask('find_patient', true); renderPatient(p.id); } }, p.name)),
        h('td', {}, p.ageYears), h('td', {}, `${p.weightKg} kg`), h('td', {}, p.eGFR ?? 'unknown'),
        h('td', {}, p.allergies.length ? p.allergies.map((a) => h('span', { className: 'badge allergy' }, a)) : 'none'),
        h('td', {}, p.ward),
      ),
    )),
  );
  const nodes = [h('section', { className: 'panel' }, h('h2', {}, 'Patients'), searchForm, table)];
  if (['DOCTOR', 'NURSE'].includes(state.user.role)) nodes.push(addPatientForm());
  setView(...nodes);
}

function addPatientForm() {
  const allergyOptions = ['penicillin', 'nsaid', 'opioid', 'paracetamol', 'aminoglycoside', 'latex'];
  return h('form', { className: 'panel', onsubmit: onAddPatient, 'aria-labelledby': 'add-title' },
    h('h2', { id: 'add-title' }, 'Admit a patient'),
    h('div', { className: 'grid' },
      h('div', {}, h('label', { for: 'p-name' }, 'Full name'), h('input', { id: 'p-name', name: 'name', required: true, maxlength: 100 })),
      h('div', {}, h('label', { for: 'p-dob' }, 'Date of birth'), h('input', { id: 'p-dob', name: 'dateOfBirth', type: 'date', required: true })),
      h('div', {}, h('label', { for: 'p-weight' }, 'Weight (kg)'), h('input', { id: 'p-weight', name: 'weightKg', type: 'number', step: '0.1', required: true })),
      h('div', {}, h('label', { for: 'p-egfr' }, 'eGFR ', h('span', { className: 'hint' }, '(leave empty if unknown)')), h('input', { id: 'p-egfr', name: 'eGFR', type: 'number', step: '1' })),
      h('div', {}, h('label', { for: 'p-ward' }, 'Ward'), h('input', { id: 'p-ward', name: 'ward', value: 'Ward 1' })),
      h('fieldset', {}, h('legend', {}, 'Allergies'),
        allergyOptions.map((a) => h('label', { className: 'hint' }, h('input', { type: 'checkbox', name: 'allergies', value: a }), ` ${a}`)),
      ),
    ),
    h('p', {}, h('button', { type: 'submit' }, 'Admit patient')),
  );
}

async function onAddPatient(e) {
  e.preventDefault();
  const f = e.target;
  const body = {
    name: f.elements.namedItem('name').value, // f.name would be the <form>'s own name attribute
    dateOfBirth: f.dateOfBirth.value,
    weightKg: f.weightKg.value === '' ? null : Number(f.weightKg.value),
    eGFR: f.eGFR.value === '' ? null : Number(f.eGFR.value),
    ward: f.ward.value,
    allergies: [...f.querySelectorAll('input[name=allergies]:checked')].map((x) => x.value),
  };
  try {
    const p = await api('POST', '/patients', body);
    showStatus('ok', `${p.name} admitted.`);
    renderPatient(p.id);
  } catch (err) {
    showError(err);
  }
}

// ------------------------------------------------------------ patient detail

async function renderPatient(id) {
  let patient, prescriptions, administrations;
  try {
    [patient, prescriptions, administrations] = await Promise.all([
      api('GET', `/patients/${id}`),
      api('GET', `/patients/${id}/prescriptions`),
      api('GET', `/patients/${id}/administrations`),
    ]);
    if (!state.drugs.length) state.drugs = await api('GET', '/drugs');
  } catch (err) {
    return showError(err);
  }

  const summary = h('section', { className: 'panel', 'aria-labelledby': 'pt-title' },
    h('p', {}, h('a', { href: '#', onclick: (e) => { e.preventDefault(); clearStatus(); renderPatients(); } }, '< All patients')),
    h('h2', { id: 'pt-title' }, `${patient.name} `, h('span', { className: 'muted' }, `(ID ${patient.id})`)),
    h('div', { className: 'grid' },
      h('div', {}, h('strong', {}, 'Age: '), `${patient.ageYears} years (born ${patient.dateOfBirth})`),
      h('div', {}, h('strong', {}, 'Weight: '), `${patient.weightKg} kg`),
      h('div', {}, h('strong', {}, 'eGFR: '), patient.eGFR ?? 'unknown'),
      h('div', {}, h('strong', {}, 'Ward: '), patient.ward),
    ),
    h('p', {}, h('strong', {}, 'Allergies: '), patient.allergies.length ? patient.allergies.map((a) => h('span', { className: 'badge allergy' }, a)) : 'No known allergies'),
  );

  const presTable = h('section', { className: 'panel', 'aria-labelledby': 'rx-title' },
    h('h2', { id: 'rx-title' }, 'Prescriptions'),
    prescriptions.length === 0 ? h('p', { className: 'muted' }, 'No prescriptions.') :
      h('table', {},
        h('thead', {}, h('tr', {}, ['Drug', 'Dose', 'Every', 'Given', 'State', 'Actions'].map((c) => h('th', { scope: 'col' }, c)))),
        h('tbody', {}, prescriptions.map((p) => prescriptionRow(p, patient))),
      ),
  );

  const history = h('section', { className: 'panel', 'aria-labelledby': 'mar-title' },
    h('h2', { id: 'mar-title' }, 'Administration record'),
    administrations.length === 0 ? h('p', { className: 'muted' }, 'Nothing given yet.') :
      h('table', {},
        h('thead', {}, h('tr', {}, ['Time', 'Drug', 'Dose', 'Nurse', 'Witness'].map((c) => h('th', { scope: 'col' }, c)))),
        h('tbody', {}, administrations.map((a) => h('tr', {},
          h('td', {}, new Date(a.administeredAt).toLocaleString()), h('td', {}, a.drugCode), h('td', {}, `${a.doseMg} mg`),
          h('td', {}, `#${a.nurseId}`), h('td', {}, a.witnessId ? `#${a.witnessId}` : '-'),
        ))),
      ),
  );

  const nodes = [summary, presTable];
  if (state.user.role === 'DOCTOR') nodes.push(prescribeForm(patient));
  nodes.push(history);
  setView(...nodes);
}

const ACTION_LABELS = { verify: 'Verify', administer: 'Give dose', suspend: 'Suspend', resume: 'Resume', complete: 'Complete', cancel: 'Cancel' };

function prescriptionRow(p, patient) {
  const actionsCell = h('td', {});
  const buttons = h('div', { className: 'actions' }, p.allowedActions.map((action) =>
    h('button', {
      type: 'button',
      className: action === 'cancel' ? 'danger' : action === 'administer' ? '' : 'secondary',
      'aria-label': `${ACTION_LABELS[action]} ${p.drugName} ${p.doseMg} mg`,
      onclick: () => (action === 'administer' ? openAdminister(p, patient, actionsCell) : doTransition(p, action, patient)),
    }, ACTION_LABELS[action]),
  ));
  actionsCell.append(buttons);
  return h('tr', {},
    h('td', {}, p.drugName, ' ', p.controlled ? h('span', { className: 'badge controlled' }, 'controlled') : null,
      p.warnings.length ? h('div', { className: 'hint' }, `Override: ${p.overrideReason || ''}`) : null),
    h('td', {}, `${p.doseMg} mg`), h('td', {}, `${p.frequencyHours} h`),
    h('td', {}, p.totalDoses ? `${p.administeredCount} / ${p.totalDoses}` : String(p.administeredCount)),
    h('td', {}, h('span', { className: `badge state-${p.state}` }, p.state)),
    actionsCell,
  );
}

async function doTransition(p, action, patient) {
  if (action === 'verify') startTask('verify');
  if (action === 'cancel' && !window.confirm(`Cancel ${p.drugName} ${p.doseMg} mg?`)) return;
  try {
    await api('POST', `/prescriptions/${p.id}/${action}`);
    if (action === 'verify') endTask('verify', true);
    showStatus('ok', `${p.drugName}: ${ACTION_LABELS[action].toLowerCase()} done.`);
    renderPatient(patient.id);
  } catch (err) {
    if (action === 'verify') endTask('verify', false);
    showError(err);
  }
}

// ------------------------------------------------------------- administer
// Variant A: one form, one "Give dose" button.
// Variant B: the same form, then an explicit read-back confirmation step
//            ("Give 10 mg Morphine to Mary O'Brien, ID 3?") before submitting.

function openAdminister(p, patient, cell) {
  startTask('administer');
  taskStep('administer', 'form_opened');
  const form = h('form', { className: 'confirm-box', onsubmit: (e) => onAdminister(e, p, patient) },
    h('label', { for: `scan-${p.id}` }, 'Scan or type the patient wristband ID'),
    h('input', { id: `scan-${p.id}`, name: 'scannedPatientId', inputmode: 'numeric', required: true, autocomplete: 'off', onchange: () => taskStep('administer', 'wristband_entered') }),
    p.controlled ? h('div', {},
      h('p', { className: 'hint' }, 'Controlled drug: a second nurse must witness.'),
      h('label', { for: `wu-${p.id}` }, 'Witness username'), h('input', { id: `wu-${p.id}`, name: 'witnessUsername', autocomplete: 'off', required: true }),
      h('label', { for: `wp-${p.id}` }, 'Witness password'), h('input', { id: `wp-${p.id}`, name: 'witnessPassword', type: 'password', autocomplete: 'off', required: true }),
    ) : null,
    h('div', { className: 'confirm-step hidden' }),
    h('p', { className: 'actions' },
      h('button', { type: 'submit' }, state.variant === 'B' ? 'Review' : 'Give dose'),
      h('button', { type: 'button', className: 'secondary', onclick: () => { endTask('administer', false); renderPatient(patient.id); } }, 'Back'),
    ),
  );
  cell.replaceChildren(form);
  form.scannedPatientId.focus();
}

async function onAdminister(e, p, patient) {
  e.preventDefault();
  const f = e.target;
  // Only plain digits become a number; anything else ("1e0", "1abc") is sent as
  // typed so the server rejects it with a clear message (defect D6).
  const scanned = f.scannedPatientId.value.trim();
  const body = { scannedPatientId: /^\d+$/.test(scanned) ? Number(scanned) : scanned };
  if (p.controlled) {
    body.witnessUsername = f.witnessUsername.value.trim();
    body.witnessPassword = f.witnessPassword.value;
  }

  if (state.variant === 'B' && !f.dataset.confirmed) {
    const step = f.querySelector('.confirm-step');
    step.replaceChildren(
      h('p', { className: 'big' }, `Give ${p.doseMg} mg ${p.drugName} to ${patient.name} (ID ${patient.id})?`),
      h('p', {}, `Wristband scanned: ${f.scannedPatientId.value || '(none)'}`),
    );
    step.classList.remove('hidden');
    taskStep('administer', 'review_shown');
    f.dataset.confirmed = '1';
    f.querySelector('button[type=submit]').textContent = 'Confirm and give';
    return;
  }

  taskStep('administer', 'submitted');
  try {
    await api('POST', `/prescriptions/${p.id}/administer`, body);
    endTask('administer', true);
    showStatus('ok', `Recorded: ${p.doseMg} mg ${p.drugName} given to ${patient.name}.`);
    renderPatient(patient.id);
  } catch (err) {
    taskError('administer');
    delete f.dataset.confirmed;
    if (state.variant === 'B') f.querySelector('button[type=submit]').textContent = 'Review';
    showError(err);
  }
}

// --------------------------------------------------------------- prescribe

function prescribeForm(patient) {
  const recommendation = h('div', { 'aria-live': 'polite' });
  const overrideWrap = h('div', { className: 'hidden' },
    h('label', { for: 'rx-override' }, 'Reason for overriding warnings ', h('span', { className: 'hint' }, '(at least 10 characters)')),
    h('textarea', { id: 'rx-override', name: 'overrideReason', maxlength: 500 }),
  );
  const form = h('form', { className: 'panel', 'aria-labelledby': 'rx-new', onsubmit: (e) => onPrescribe(e, patient, overrideWrap) },
    h('h2', { id: 'rx-new' }, 'New prescription'),
    h('div', { className: 'grid' },
      h('div', {}, h('label', { for: 'rx-drug' }, 'Drug'),
        h('select', { id: 'rx-drug', name: 'drugCode', required: true, onchange: (e) => onDrugChange(e, patient, recommendation, form) },
          h('option', { value: '' }, 'Choose a drug'),
          state.drugs.map((d) => h('option', { value: d.code }, `${d.name}${d.controlled ? ' (controlled)' : ''}`)),
        )),
      h('div', {}, h('label', { for: 'rx-dose' }, 'Dose (mg)'), h('input', { id: 'rx-dose', name: 'doseMg', type: 'number', step: 'any', min: '0', required: true })),
      h('div', {}, h('label', { for: 'rx-freq' }, 'Every (hours)'), h('input', { id: 'rx-freq', name: 'frequencyHours', type: 'number', min: '1', max: '72', step: '1', required: true })),
      h('div', {}, h('label', { for: 'rx-total' }, 'Number of doses ', h('span', { className: 'hint' }, '(empty = until stopped)')), h('input', { id: 'rx-total', name: 'totalDoses', type: 'number', min: '1', max: '100', step: '1' })),
    ),
    recommendation,
    overrideWrap,
    h('p', {}, h('button', { type: 'submit' }, 'Prescribe')),
  );
  return form;
}

async function onDrugChange(e, patient, box, form) {
  const code = e.target.value;
  box.replaceChildren();
  if (!code) return;
  startTask('prescribe');
  try {
    const { drug, recommended, suggestedFrequencyHours } = await api('POST', '/dose-preview', { patientId: patient.id, drugCode: code });
    form.doseMg.value = recommended.contraindicated ? '' : recommended.doseMg;
    form.frequencyHours.value = suggestedFrequencyHours ?? '';
    box.replaceChildren(h('div', { className: `msg ${recommended.contraindicated ? 'error' : 'ok'}` },
      recommended.contraindicated ? 'Not recommended for this patient.' : `Recommended: ${recommended.doseMg} mg (${recommended.basis}-based). Max ${drug.maxSingleDoseMg} mg per dose, ${drug.maxDailyMg} mg per day, at least ${drug.minIntervalHours} h apart.`,
      recommended.notes.length ? h('ul', {}, recommended.notes.map((n) => h('li', {}, n))) : null,
    ));
  } catch (err) {
    showError(err);
  }
}

async function onPrescribe(e, patient, overrideWrap) {
  e.preventDefault();
  const f = e.target;
  const body = {
    patientId: patient.id,
    drugCode: f.drugCode.value,
    doseMg: Number(f.doseMg.value),
    frequencyHours: Number(f.frequencyHours.value),
  };
  if (f.totalDoses.value) body.totalDoses = Number(f.totalDoses.value);
  if (!overrideWrap.classList.contains('hidden') && f.overrideReason.value.trim()) body.overrideReason = f.overrideReason.value;
  try {
    const p = await api('POST', '/prescriptions', body);
    endTask('prescribe', true);
    showStatus('ok', `Prescribed ${p.drugName} ${p.doseMg} mg. Awaiting pharmacist verification.`);
    renderPatient(patient.id);
  } catch (err) {
    taskError('prescribe');
    if (err.body.error === 'OVERRIDE_REQUIRED') {
      overrideWrap.classList.remove('hidden');
      showStatus('warn', 'Please review these warnings. To continue, give a reason and press Prescribe again.', errorDetails(err));
      f.overrideReason.focus();
    } else {
      showError(err);
    }
  }
}

// ------------------------------------------------------------------- admin

async function renderAdmin() {
  let users, auditRows, metrics, uxEvents;
  try {
    [users, auditRows, metrics, uxEvents] = await Promise.all([
      api('GET', '/users'), api('GET', '/audit?limit=50'), api('GET', '/metrics'), api('GET', '/ux-events'),
    ]);
  } catch (err) {
    return showError(err);
  }

  const usersPanel = h('section', { className: 'panel', 'aria-labelledby': 'u-title' },
    h('h2', { id: 'u-title' }, 'Staff accounts'),
    h('table', {},
      h('thead', {}, h('tr', {}, ['Username', 'Name', 'Role', 'Failed logins', 'Status', ''].map((c) => h('th', { scope: 'col' }, c)))),
      h('tbody', {}, users.map((u) => h('tr', {},
        h('td', {}, u.username), h('td', {}, u.fullName), h('td', {}, u.role), h('td', {}, u.failedLogins),
        h('td', {}, u.locked ? h('span', { className: 'badge allergy' }, 'locked') : 'active'),
        h('td', {}, u.locked || u.failedLogins ? h('button', { type: 'button', className: 'secondary', onclick: () => unlock(u.id) }, 'Unlock') : null),
      ))),
    ),
    h('form', { onsubmit: onCreateUser, className: 'grid' },
      h('div', {}, h('label', { for: 'nu-username' }, 'New username'), h('input', { id: 'nu-username', name: 'username', required: true })),
      h('div', {}, h('label', { for: 'nu-name' }, 'Full name'), h('input', { id: 'nu-name', name: 'fullName', required: true })),
      h('div', {}, h('label', { for: 'nu-role' }, 'Role'), h('select', { id: 'nu-role', name: 'role' }, ['NURSE', 'DOCTOR', 'PHARMACIST', 'ADMIN'].map((r) => h('option', { value: r }, r)))),
      h('div', {}, h('label', { for: 'nu-pass' }, 'Initial password'), h('input', { id: 'nu-pass', name: 'password', type: 'password', autocomplete: 'new-password', required: true })),
      h('div', {}, h('button', { type: 'submit' }, 'Create account')),
    ),
  );

  const byVariant = {};
  for (const ev of uxEvents) {
    const k = `${ev.task} / ${ev.variant}`;
    byVariant[k] = byVariant[k] || { n: 0, ok: 0, ms: 0, errors: 0 };
    byVariant[k].n += 1;
    byVariant[k].ok += ev.success ? 1 : 0;
    byVariant[k].ms += ev.durationMs;
    byVariant[k].errors += ev.errorCount;
  }
  const uxPanel = h('section', { className: 'panel', 'aria-labelledby': 'ux-title' },
    h('h2', { id: 'ux-title' }, 'Usability study data (A/B)'),
    Object.keys(byVariant).length === 0 ? h('p', { className: 'muted' }, 'No UX events yet.') :
      h('table', {},
        h('thead', {}, h('tr', {}, ['Task / variant', 'Attempts', 'Success rate', 'Mean time', 'Errors'].map((c) => h('th', { scope: 'col' }, c)))),
        h('tbody', {}, Object.entries(byVariant).map(([k, s]) => h('tr', {},
          h('td', {}, k), h('td', {}, s.n), h('td', {}, `${Math.round((100 * s.ok) / s.n)}%`), h('td', {}, `${(s.ms / s.n / 1000).toFixed(1)} s`), h('td', {}, s.errors),
        ))),
      ),
  );

  const auditPanel = h('section', { className: 'panel', 'aria-labelledby': 'a-title' },
    h('h2', { id: 'a-title' }, 'Audit log (latest 50)'),
    h('table', {},
      h('thead', {}, h('tr', {}, ['Time', 'User', 'Action', 'Entity', 'Outcome'].map((c) => h('th', { scope: 'col' }, c)))),
      h('tbody', {}, auditRows.map((a) => h('tr', {},
        h('td', {}, new Date(a.ts).toLocaleString()), h('td', {}, a.actorUsername || '-'), h('td', {}, a.action),
        h('td', {}, a.entity ? `${a.entity} ${a.entityId ?? ''}` : '-'), h('td', {}, a.outcome),
      ))),
    ),
  );

  const metricsPanel = h('section', { className: 'panel', 'aria-labelledby': 'm-title' },
    h('h2', { id: 'm-title' }, 'Metrics'),
    // tabindex: the box scrolls, so keyboard users must be able to focus it to
    // scroll (WCAG 2.1.1; axe "scrollable-region-focusable", defect D10).
    h('pre', { tabindex: '0', 'aria-labelledby': 'm-title' }, JSON.stringify(metrics, null, 2)));

  setView(usersPanel, uxPanel, auditPanel, metricsPanel);
}

async function unlock(id) {
  try {
    await api('POST', `/users/${id}/unlock`);
    showStatus('ok', 'Account unlocked.');
    renderAdmin();
  } catch (err) {
    showError(err);
  }
}

async function onCreateUser(e) {
  e.preventDefault();
  const f = e.target;
  try {
    await api('POST', '/users', { username: f.username.value.trim(), fullName: f.fullName.value, role: f.role.value, password: f.password.value });
    showStatus('ok', 'Account created.');
    renderAdmin();
  } catch (err) {
    showError(err);
  }
}

// -------------------------------------------------------------------- boot

async function boot() {
  try {
    const saved = JSON.parse(sessionStorage.getItem('wardrx') || 'null');
    if (saved && saved.token) {
      state.token = saved.token;
      state.user = saved.user;
      const me = await api('GET', '/me');
      state.user = me.user;
      state.variant = chooseVariant(me.uiVariant);
      renderWhoami();
      return renderHome();
    }
  } catch { /* fall through to login */ }
  state.token = null;
  state.variant = chooseVariant('A');
  renderLogin();
}

document.addEventListener('DOMContentLoaded', boot);
