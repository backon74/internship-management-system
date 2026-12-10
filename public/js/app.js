// Application shell: session handling, role-based navigation, hash router and the request inspector dock.
import { api, request, session, onCall, calls, setUnauthorizedHandler } from './api.js';
import { html, raw, mount, $, icon, avatar, roleLabel, toast, toastError, esc, openModal, formData, showFieldErrors, setLoading } from './ui.js';
import { renderLogin } from './views/login.js';
import * as dashboard from './views/dashboard.js';
import * as opportunities from './views/opportunities.js';
import * as applications from './views/applications.js';
import * as placements from './views/placements.js';
import * as profile from './views/profile.js';
import * as admin from './views/admin.js';
import * as lab from './views/lab.js';
import * as postings from './views/postings.js';

const app = $('#app');
let wired = false; // global listeners are attached once, even after sign-out and sign-in again

// Navigation per role. Each role only sees the screens its API permissions allow.
const NAV = {
  student: [
    ['#/', 'home', 'Overview'],
    ['#/opportunities', 'briefcase', 'Opportunities'],
    ['#/applications', 'file', 'My Applications'],
    ['#/placements', 'folder', 'My Placement'],
    ['#/profile', 'user', 'Profile']
  ],
  coordinator: [
    ['#/', 'home', 'Overview'],
    ['#/applications', 'file', 'Applications'],
    ['#/opportunities', 'briefcase', 'Opportunities'],
    ['#/placements', 'folder', 'Placements'],
    ['#/companies', 'building', 'Companies'],
    ['#/lab', 'flask', 'Concurrency Lab']
  ],
  administrator: [
    ['#/', 'home', 'Overview'],
    ['#/users', 'users', 'Users'],
    ['#/applications', 'file', 'Applications'],
    ['#/opportunities', 'briefcase', 'Opportunities'],
    ['#/placements', 'folder', 'Placements'],
    ['#/companies', 'building', 'Companies'],
    ['#/audit', 'activity', 'Audit Logs'],
    ['#/lab', 'flask', 'Concurrency Lab']
  ],
  academic_supervisor: [
    ['#/', 'home', 'Overview'],
    ['#/placements', 'folder', 'Placements'],
    ['#/opportunities', 'briefcase', 'Opportunities']
  ],
  company_supervisor: [
    ['#/', 'home', 'Overview'],
    ['#/postings', 'briefcase', 'Company Postings'],
    ['#/placements', 'folder', 'Assigned Placements'],
    ['#/opportunities', 'search', 'All Opportunities']
  ]
};

// Route table: [pattern, view function, breadcrumb label]
const ROUTES = [
  [/^\/$/, dashboard.render, 'Overview'],
  [/^\/opportunities$/, opportunities.render, 'Opportunities'],
  [/^\/applications$/, applications.render, 'Applications'],
  [/^\/placements$/, placements.renderList, 'Placements'],
  [/^\/placements\/([a-f0-9]{24})$/, placements.renderDetail, 'Placement'],
  [/^\/profile$/, profile.render, 'Profile'],
  [/^\/users$/, admin.renderUsers, 'Users'],
  [/^\/companies$/, admin.renderCompanies, 'Companies'],
  [/^\/audit$/, admin.renderAudit, 'Audit Logs'],
  [/^\/lab$/, lab.render, 'Concurrency Lab'],
  [/^\/postings$/, postings.render, 'Company Postings']
];

function logout(message) {
  session.clear();
  if (message) toast(message, { code: 401, kind: 'err' });
  location.hash = '#/';
  start();
}
setUnauthorizedHandler(() => logout('Your session has expired or the account was deactivated.'));

// Changing the password cancels every token of the account, so the user signs in again afterwards.
function passwordModal() {
  openModal({
    title: 'Change password', subtitle: 'You will be signed out on every device.',
    body: html`<form id="pw-form" novalidate>
      <div class="field"><label>Current password</label><input name="currentPassword" type="password" autocomplete="current-password"></div>
      <div class="field"><label>New password <span class="mono">8+ chars, upper, lower, digit</span></label><input name="newPassword" type="password" autocomplete="new-password"></div>
    </form>`,
    foot: html`<button class="btn" data-close>Cancel</button><button class="btn dark" data-ok>${icon('check')} Change password</button>`,
    onMount: (o, close) => {
      const form = $('#pw-form', o);
      form.addEventListener('submit', (e) => { e.preventDefault(); $('[data-ok]', o).click(); });
      $('[data-ok]', o).addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        setLoading(btn, true);
        try { await api.patch('/auth/password', formData(form)); close(true); logout(); toast('Password changed. Please sign in again.', { code: 200 }); } catch (err) { setLoading(btn, false); showFieldErrors(form, err); toastError(err); }
      });
    }
  });
}

function shell(user) {
  const nav = NAV[user.role] || [];
  mount(app, html`
    <div class="shell">
      <aside class="sidebar">
        <div class="brand">
          <span class="brand-mark"></span>
          <div><div class="brand-name">Internship&nbsp;MS</div><div class="brand-sub">mongodb · express</div></div>
        </div>
        <div class="nav-label">Workspace</div>
        <nav class="nav" id="nav">
          ${nav.map(([href, ic, label]) => html`<a href="${href}" data-href="${href}">${icon(ic)}<span>${label}</span></a>`)}
        </nav>
        <div class="nav-label">Session</div>
        <nav class="nav">
          <a href="#" data-action="toggle-inspector">${icon('terminal')}<span>Request inspector</span></a>
          <a href="#" data-action="password">${icon('lock')}<span>Change password</span></a>
          <a href="#" data-action="logout">${icon('logout')}<span>Sign out</span></a>
        </nav>
        <div class="sidebar-foot">
          <div class="db-status" id="db-status"><span class="dot"></span><div>Checking API…<small>GET /api/health</small></div></div>
        </div>
      </aside>
      <section class="main">
        <header class="topbar">
          <div class="crumbs" id="crumbs"></div>
          <div class="spacer"></div>
          <div class="user-chip">
            ${avatar(user.fullName, user.role)}
            <div class="who">${user.fullName}<small>${roleLabel(user.role)}</small></div>
          </div>
        </header>
        <div class="content" id="content"></div>
      </section>
    </div>
    <div class="dock" id="dock">
      <div class="dock-title">${icon('database')}<span>API calls</span></div>
      <div class="dock-calls" id="dock-calls"><span class="dock-empty">Every request this page makes appears here with its HTTP status and time.</span></div>
      <button class="icon-btn" data-action="toggle-inspector" aria-label="Open request inspector">${icon('eye')}</button>
    </div>`);

  if (wired) { calls.slice(0, 12).reverse().forEach(addCall); pingHealth(); return; }
  wired = true;
  app.addEventListener('click', (e) => {
    const a = e.target.closest('[data-action]');
    if (!a) return;
    if (a.dataset.action === 'logout') { e.preventDefault(); logout(); }
    if (a.dataset.action === 'password') { e.preventDefault(); passwordModal(); }
    if (a.dataset.action === 'toggle-inspector') { e.preventDefault(); toggleInspector(); }
    if (a.dataset.action === 'call') { e.preventDefault(); toggleInspector(Number(a.dataset.id)); }
  });

  // Fill the dock with calls already made (e.g. the login request), then listen for new ones.
  calls.slice(0, 12).reverse().forEach(addCall);
  onCall(addCall);
  pingHealth();
  setInterval(pingHealth, 30000);
}

async function pingHealth() {
  const el = $('#db-status');
  if (!el) return;
  try {
    const t0 = performance.now();
    const res = await fetch('/api/health');
    const ms = Math.round(performance.now() - t0);
    el.className = `db-status ${res.ok ? 'ok' : 'down'}`;
    mount(el, html`<span class="dot"></span><div>${res.ok ? 'API connected' : 'Waiting for database'}<small>replica set rs0 · ${ms} ms</small></div>`);
  } catch {
    el.className = 'db-status down';
    mount(el, html`<span class="dot"></span><div>API offline<small>start with npm start</small></div>`);
  }
}

function codeClass(s) {
  if (s === 409) return 'c409';
  if (s >= 200 && s < 300) return 'c2';
  if (s >= 400 && s < 500) return 'c4';
  return 'c5';
}

function addCall(c) {
  const box = $('#dock-calls');
  if (!box) return;
  const emptyEl = $('.dock-empty', box);
  if (emptyEl) emptyEl.remove();
  box.insertAdjacentHTML('afterbegin', String(html`
    <button class="call" data-action="call" data-id="${c.id}" title="${c.method} /api${c.path}">
      <span class="code ${codeClass(c.status)}">${c.status || '—'}</span>${c.method} ${c.path.split('?')[0].replace(/[a-f0-9]{24}/g, (m) => `…${m.slice(-4)}`)}<span class="ms">${c.ms}ms</span>
    </button>`));
  while (box.children.length > 14) box.lastElementChild.remove();
}

// Colourised JSON for the inspector (built from escaped text, so it is safe to insert).
function prettyJson(value) {
  const text = esc(JSON.stringify(value, null, 2) || 'null');
  return raw(text
    .replace(/(&quot;[^&]*?&quot;)(\s*:)/g, '<span class="k">$1</span>$2')
    .replace(/:\s(&quot;.*?&quot;)/g, ': <span class="s">$1</span>')
    .replace(/:\s(-?\d+(\.\d+)?|true|false|null)/g, ': <span class="n">$1</span>'));
}

function toggleInspector(id) {
  const existing = $('.inspector');
  if (existing && (!id || Number(existing.dataset.id) === id)) { existing.remove(); return; }
  if (existing) existing.remove();
  const c = id ? calls.find((x) => x.id === id) : calls[0];
  const el = document.createElement('div');
  el.className = 'inspector';
  el.dataset.id = c ? c.id : 0;
  el.innerHTML = String(c ? html`
    <header><span class="call"><span class="code ${codeClass(c.status)}">${c.status}</span></span>
      <span>${c.method} /api${c.path}</span><span style="margin-left:auto;opacity:.5">${c.ms} ms</span></header>
    ${c.body !== undefined ? html`<pre><span style="opacity:.5">// request body</span>\n${prettyJson(c.body)}</pre>` : ''}
    <pre><span style="opacity:.5">// response</span>\n${prettyJson(c.data)}</pre>`
    : html`<header>No requests yet.</header>`);
  document.body.appendChild(el);
}

async function route() {
  const user = session.get() && session.get().user;
  if (!user) return;
  const path = (location.hash || '#/').slice(1) || '/';
  const content = $('#content');
  const insp = $('.inspector'); if (insp) insp.remove();

  let match = null;
  for (const [re, view, label] of ROUTES) {
    const m = path.match(re);
    if (m) { match = { view, label, params: m.slice(1) }; break; }
  }
  // Highlight the nav item (detail pages highlight their parent list).
  document.querySelectorAll('#nav a').forEach((a) => {
    const href = a.dataset.href.slice(1);
    a.classList.toggle('active', href === '/' ? path === '/' : path.startsWith(href));
  });
  mount($('#crumbs'), html`internship_management <span style="opacity:.4">/</span> <b>${match ? match.label : 'Not found'}</b>`);

  const view = document.createElement('div');
  view.className = 'view';
  content.replaceChildren(view);
  content.scrollTop = 0;
  if (!match) { mount(view, html`<div class="empty">${icon('info')}<div>This page does not exist.</div></div>`); return; }
  try {
    await match.view({ el: view, user, params: match.params, refresh: route });
    // Archive kicker above the page title, e.g. "FILE // 03 · APPLICATIONS".
    const h1 = view.querySelector('.page-head h1');
    const n = ROUTES.findIndex((r) => r[1] === match.view) + 1;
    if (h1) h1.dataset.k = `${String(n).padStart(2, '0')} · ${match.label.toUpperCase()}`;
  } catch (err) {
    mount(view, html`<div class="empty">${icon('info')}<div><b>${err.status || ''}</b> ${err.message}</div></div>`);
  }
}

function start() {
  window.removeEventListener('hashchange', route);
  const s = session.get();
  if (!s || !s.token) {
    renderLogin(app, async (email, password) => {
      const data = await api.post('/auth/login', { email, password });
      session.set({ token: data.token, user: data.user });
      toast(`Signed in as ${roleLabel(data.user.role)}`, { code: 200 });
      location.hash = '#/';
      start();
    });
    return;
  }
  shell(s.user);
  window.addEventListener('hashchange', route);
  route();
}

// Validate a stored session once on load (the token may have expired while the tab was closed).
(async () => {
  const s = session.get();
  if (s && s.token) {
    const { status } = await request('GET', '/opportunities?limit=1');
    if (status === 401) session.clear();
  }
  start();
})();
