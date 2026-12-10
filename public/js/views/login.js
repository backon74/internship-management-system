import { api } from '../api.js';
import { html, mount, $, $$, icon, ROLE, openModal, formData, showFieldErrors, setLoading, toast, toastError } from '../ui.js';

// Seeded demo accounts (created by npm run setup, reset by npm run prepare-data).
const DEMO = [
  ['student', 'maryam.alsayed@example.edu', 'Maryam Al Sayed'],
  ['coordinator', 'mona.alrashed@example.edu', 'Reviews & approves'],
  ['administrator', 'nadia.alhashimi@example.edu', 'Users & audit'],
  ['academic_supervisor', 'samir.haddad@example.edu', 'Gives feedback'],
  ['company_supervisor', 'fatima.albinali@example.edu', 'Evaluates interns']
];

// The internship lifecycle drawn on the left: each node is a collection the record passes through.
const NODES = [
  { x: 8, y: 22, label: 'students', ic: 'graduation' },
  { x: 36, y: 10, label: 'applications', ic: 'file', hot: true },
  { x: 64, y: 22, label: 'transaction', ic: 'zap', dark: true },
  { x: 86, y: 10, label: 'placements', ic: 'folder', hot: true },
  { x: 22, y: 78, label: 'companies', ic: 'building' },
  { x: 50, y: 92, label: 'opportunities', ic: 'briefcase' },
  { x: 78, y: 78, label: 'progress_reports', ic: 'send' },
  { x: 88, y: 56, label: 'evaluations', ic: 'star' }
];

export function renderLogin(app, onLogin) {
  mount(app, html`
    <div class="login">
      <section class="login-art" aria-hidden="true">
        <div class="brand"><span class="brand-mark"></span>
          <div><div class="brand-name">Internship&nbsp;MS</div><div class="brand-sub">COSC 412 · American University of Bahrain</div></div>
        </div>
        <div class="pipeline">
          <svg class="wire" viewBox="0 0 100 100" preserveAspectRatio="none">
            <defs><linearGradient id="hot" x1="0" x2="1"><stop offset="0" stop-color="#f4f4f4"/><stop offset="1" stop-color="#6b6b6b"/></linearGradient></defs>
            <path d="M8 22 C 20 22, 24 10, 36 10 S 52 22, 64 22 S 76 10, 86 10" class="hot" vector-effect="non-scaling-stroke"/>
            <path d="M22 78 C 34 78, 38 92, 50 92 S 66 78, 78 78 S 86 62, 88 56" vector-effect="non-scaling-stroke"/>
            <path d="M50 92 C 50 60, 36 40, 36 10" vector-effect="non-scaling-stroke"/>
            <path d="M86 10 C 94 30, 80 60, 78 78" vector-effect="non-scaling-stroke"/>
          </svg>
          ${NODES.map((n, i) => html`
            <div class="p-node ${n.hot ? 'hot' : ''} ${n.dark ? 'dark' : ''}" style="left:${n.x}%;top:${n.y}%;--i:${i}">
              <i>${icon(n.ic)}</i><span class="mono">${n.label}</span>
            </div>`)}
        </div>
        <h1>One <em>source of truth</em> for every internship.</h1>
        <p>Students apply, coordinators approve inside a multi-document transaction, supervisors follow progress and evaluate,
           all stored in nine MongoDB collections behind a secured Express API.</p>
        <div class="login-meta">
          <span class="tag">JWT + bcrypt</span><span class="tag">RBAC · 5 roles</span>
          <span class="tag">$jsonSchema</span><span class="tag">ACID transactions</span><span class="tag">mongodump</span>
        </div>
      </section>

      <section class="login-form">
        <h2>Sign in</h2>
        <p>Pick a demo role or enter an account. Every seeded account uses the password <span class="mono">Test@1234</span>.</p>
        <div class="role-chips">
          ${DEMO.map(([role, email, hint], i) => html`
            <button type="button" class="role-chip" data-email="${email}"
              style="--f:var(--${ROLE[role].color});--f2:var(--${ROLE[role].color}-2);--fi:var(--${ROLE[role].color}-ink);--i:${i}">
              <b>${ROLE[role].label}</b><small>${hint}</small>
            </button>`)}
        </div>
        <div class="divider">or with email</div>
        <form id="login-form" novalidate>
          <div id="login-error"></div>
          <div class="field"><label for="email">Email</label>
            <input id="email" name="email" type="email" autocomplete="username" placeholder="name@example.edu" required></div>
          <div class="field"><label for="password">Password</label>
            <input id="password" name="password" type="password" autocomplete="current-password" placeholder="••••••••" required></div>
          <button class="btn dark" type="submit" style="width:100%;justify-content:center;padding:12px">Sign in ${icon('arrow')}</button>
          <button class="btn" type="button" id="register" style="width:100%;justify-content:center;margin-top:10px">${icon('graduation')} Create a student account</button>
          <p class="help" style="margin-top:14px">Five wrong passwords for one account in 15 minutes are blocked with <span class="mono">429</span> (rate limiting).</p>
        </form>
      </section>
    </div>`);

  const form = $('#login-form');
  $$('.role-chip').forEach((chip) => chip.addEventListener('click', () => {
    $$('.role-chip').forEach((c) => c.classList.remove('picked'));
    chip.classList.add('picked');
    form.email.value = chip.dataset.email;
    form.password.value = 'Test@1234';
    form.querySelector('button[type=submit]').focus();
  }));

  $('#register').addEventListener('click', () => registerModal((email) => {
    form.email.value = email; form.password.value = ''; form.password.focus();
  }));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    btn.classList.add('loading');
    try {
      await onLogin(form.email.value.trim(), form.password.value);
    } catch (err) {
      btn.classList.remove('loading');
      mount($('#login-error'), html`<div class="form-error"><b class="mono">${err.status}</b> ${err.message}</div>`);
    }
  });
}

// Students register themselves. Staff accounts are created by an administrator.
function registerModal(onDone) {
  return openModal({
    title: 'Create a student account', subtitle: 'The account and the student profile are saved together in one transaction.', wide: true,
    body: html`<form id="reg-form" novalidate>
      <div class="grid-2">
        <div class="field"><label>Full name</label><input name="fullName" autocomplete="name"></div>
        <div class="field"><label>Student number <span class="mono">capitals and digits</span></label><input name="studentNumber" placeholder="S2026100"></div>
        <div class="field"><label>Email</label><input name="email" type="email" autocomplete="email"></div>
        <div class="field"><label>Password <span class="mono">8+ chars, upper, lower, digit</span></label><input name="password" type="password" autocomplete="new-password"></div>
        <div class="field"><label>Major</label><input name="major"></div>
        <div class="field"><label>Academic year</label><select name="academicYear">${['Year 1', 'Year 2', 'Year 3', 'Year 4'].map((y) => html`<option>${y}</option>`)}</select></div>
      </div>
      <div class="field"><label>Skills <span class="mono">comma separated, optional</span></label><input name="skills" placeholder="Python, SQL"></div>
    </form>`,
    foot: html`<button class="btn" data-close>Cancel</button><button class="btn dark" data-ok>${icon('check')} Create account</button>`,
    onMount: (o, close) => {
      const form = $('#reg-form', o);
      $('[data-ok]', o).addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        const d = formData(form);
        d.skills = (d.skills || '').split(',').map((s) => s.trim()).filter(Boolean);
        setLoading(btn, true);
        try {
          await api.post('/auth/register', d);
          toast('Account created. You can sign in now.', { code: 201 });
          close(true); onDone(d.email);
        } catch (err) { setLoading(btn, false); showFieldErrors(form, err); toastError(err); }
      });
    }
  });
}
