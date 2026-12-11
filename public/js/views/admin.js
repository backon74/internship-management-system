import { api, qs } from '../api.js';
import { html, mount, $, $$, icon, status, date, dateTime, avatar, roleLabel, ROLE, openModal, formData, showFieldErrors, toast, toastError, setLoading, empty, pretty, coverFor } from '../ui.js';

/* ───────── Users (administrator) ───────── */
export async function renderUsers({ el, user }) {
  const state = { role: '' };
  mount(el, html`
    <div class="page-head">
      <div><h1>Users</h1><p>Passwords are stored as bcrypt hashes (cost 12) and are never returned. A deactivated account is blocked on its
        next request, even with a valid token, because the API reloads the user every time.</p></div>
      <div class="actions"><button class="btn dark" data-act="new">${icon('plus')} New staff account</button></div>
    </div>
    <div class="pills" id="role-filters" style="margin-bottom:18px">
      ${['', ...Object.keys(ROLE)].map((r) => html`<button class="pill-filter ${r === '' ? 'active' : ''}" data-role="${r}"><span>Role:</span>${r ? roleLabel(r) : 'All'}</button>`)}
    </div>
    <div id="user-table"></div>`);
  const box = $('#user-table', el);
  let rows = [];
  async function load() {
    const res = await api.get(`/users${qs({ role: state.role })}`);
    rows = res.data;
    mount(box, html`<div class="table-wrap"><table>
      <thead><tr><th>Name</th><th>Role</th><th>Created</th><th>Status</th><th style="text-align:right">Access</th></tr></thead>
      <tbody>${rows.map((u, i) => html`<tr style="--i:${i}">
        <td><div style="display:flex;gap:10px;align-items:center">${avatar(u.fullName, u.role)}<div>${u.fullName}<span class="sub">${u.email}</span></div></div></td>
        <td><span class="tag" style="background:var(--${ROLE[u.role].color});color:var(--${ROLE[u.role].color}-ink)">${roleLabel(u.role)}</span></td>
        <td>${date(u.createdAt)}</td>
        <td>${status(u.isActive ? 'active' : 'inactive')}</td>
        <td><div class="row-actions">${String(u._id) === String(user.id) ? html`<span class="muted mono" style="font-size:11px">you</span>`
          : html`${u.role !== 'student' ? html`<button class="btn sm" data-role-of="${u._id}">${icon('edit')} Role</button>` : ''}<button class="btn sm ${u.isActive ? 'danger' : ''}" data-toggle="${u._id}" data-active="${u.isActive}">${u.isActive ? 'Deactivate' : 'Activate'}</button>`}</div></td>
      </tr>`)}</tbody></table></div>`);
  }
  $$('#role-filters .pill-filter', el).forEach((b) => b.addEventListener('click', () => {
    $$('#role-filters .pill-filter', el).forEach((x) => x.classList.remove('active'));
    b.classList.add('active'); state.role = b.dataset.role; load();
  }));
  el.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-toggle]');
    const r = e.target.closest('[data-role-of]');
    const n = e.target.closest('[data-act="new"]');
    try {
      if (t) {
        setLoading(t, true);
        const res = await api.patch(`/users/${t.dataset.toggle}/status`, { isActive: t.dataset.active !== 'true' });
        toast(res.message, { code: 200 }); load();
      }
      if (r && await roleModal(rows.find((u) => u._id === r.dataset.roleOf))) load();
      if (n && await newUserModal()) load();
    } catch (err) { if (t) setLoading(t, false); toastError(err); }
  });
  await load();
}

const STAFF = ['coordinator', 'academic_supervisor', 'company_supervisor', 'administrator'];

// Role choice plus the company, which only a company supervisor has.
const roleFields = (companies, selected, companyId) => html`
  <div class="field"><label>Role</label><select name="role">
    ${STAFF.map((r) => html`<option value="${r}" ${r === selected ? 'selected' : ''}>${roleLabel(r)}</option>`)}</select></div>
  <div class="field" data-company><label>Company <span class="mono">users.companyId</span></label><select name="companyId">
    ${companies.map((c) => html`<option value="${c._id}" ${c._id === companyId ? 'selected' : ''}>${c.companyName}</option>`)}</select></div>`;
function wireRoleFields(form) {
  const sync = () => { $('[data-company]', form).hidden = form.role.value !== 'company_supervisor'; };
  form.role.addEventListener('change', sync); sync();
  return () => { const d = formData(form); if (d.role !== 'company_supervisor') delete d.companyId; return d; };
}

async function roleModal(u) {
  const companies = (await api.get('/companies')).data;
  return openModal({
    title: 'Change role', subtitle: u.fullName,
    body: html`<form id="role-form" novalidate>${roleFields(companies, u.role, u.companyId)}
      <div class="callout">${icon('lock')}<div>The new role applies immediately: every token of this account is cancelled, so the user signs in again.</div></div></form>`,
    foot: html`<button class="btn" data-close>Cancel</button><button class="btn dark" data-ok>${icon('check')} Change role</button>`,
    onMount: (o, close) => {
      const read = wireRoleFields($('#role-form', o));
      $('[data-ok]', o).addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        setLoading(btn, true);
        try { await api.patch(`/users/${u._id}/role`, read()); toast('Role changed.', { code: 200 }); close(true); } catch (err) { setLoading(btn, false); showFieldErrors($('#role-form', o), err); toastError(err); }
      });
    }
  });
}

async function newUserModal() {
  const companies = (await api.get('/companies')).data;
  return openModal({
    title: 'New staff account', subtitle: 'Students register themselves; staff accounts are created by an administrator.',
    body: html`<form id="user-form" novalidate>
      <div class="field"><label>Full name</label><input name="fullName"></div>
      <div class="field"><label>Email</label><input name="email" type="email"></div>
      ${roleFields(companies, 'coordinator')}
      <div class="field"><label>Temporary password <span class="mono">8+ chars, upper, lower, digit</span></label><input name="password" type="password"></div>
    </form>`,
    foot: html`<button class="btn" data-close>Cancel</button><button class="btn dark" data-ok>${icon('check')} Create account</button>`,
    onMount: (o, close) => {
      const form = $('#user-form', o);
      const read = wireRoleFields(form);
      $('[data-ok]', o).addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        setLoading(btn, true);
        try { await api.post('/users', read()); toast('Account created.', { code: 201 }); close(true); } catch (err) { setLoading(btn, false); showFieldErrors(form, err); toastError(err); }
      });
    }
  });
}

/* ───────── Companies (administrator, coordinator) ───────── */
export async function renderCompanies({ el, user }) {
  const isAdmin = user.role === 'administrator';
  mount(el, html`
    <div class="page-head">
      <div><h1>Companies</h1><p>New companies start unverified and cannot publish opportunities until an administrator verifies them.
        Opportunity counts come from a <span class="mono">$lookup</span> on the one-to-many relationship.</p></div>
      <div class="actions"><label class="search">${icon('search')}<input id="co-search" placeholder="Search companies…" maxlength="50"></label>
        <button class="btn dark" data-act="new">${icon('plus')} Add company</button></div>
    </div>
    <div id="co-list"></div>`);
  const box = $('#co-list', el);
  let rows = [];
  async function load(search = '') {
    const res = await api.get(`/companies${qs({ search })}`);
    rows = res.data;
    mount(box, rows.length ? html`<div class="folders">${rows.map((c, i) => html`
      <div class="folder c-${c.isVerified ? coverFor(c._id) : 'stone'}" style="--i:${i};cursor:default">
        <div class="folder-body">
          <div class="folder-top"><span class="folder-icon">${icon('building')}</span>${status(c.isVerified ? 'verified' : 'unverified')}</div>
          <h3>${c.companyName}</h3>
          <div class="muted" style="font-size:12.5px;margin-top:4px">${c.industry} · ${c.address && c.address.city ? c.address.city : '—'}</div>
          <div class="folder-foot">
            <span><span class="folder-num" style="font-size:22px">${c.openCount}</span><small> open / ${c.opportunityCount}</small></span>
            ${isAdmin ? html`<button class="btn sm" data-verify="${c._id}" data-v="${c.isVerified}">${c.isVerified ? 'Unverify' : html`${icon('check')} Verify`}</button>` : ''}
          </div>
        </div>
      </div>`)}</div>` : empty('No companies found.', 'building'));
  }
  let t;
  $('#co-search', el).addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => load(e.target.value.trim()), 250); });
  el.addEventListener('click', async (e) => {
    const v = e.target.closest('[data-verify]');
    const n = e.target.closest('[data-act="new"]');
    try {
      if (v) { setLoading(v, true); await api.patch(`/companies/${v.dataset.verify}`, { isVerified: v.dataset.v !== 'true' }); toast('Company updated.', { code: 200 }); load(); }
      if (n && await companyModal()) load();
    } catch (err) { if (v) setLoading(v, false); toastError(err); }
  });
  await load();
}

function companyModal() {
  return openModal({
    title: 'Add company', subtitle: 'The address is stored as an embedded document.', wide: true,
    body: html`<form id="co-form" novalidate>
      <div class="grid-2">
        <div class="field"><label>Company name</label><input name="companyName"></div>
        <div class="field"><label>Industry</label><input name="industry" placeholder="Technology"></div>
        <div class="field"><label>Contact email</label><input name="contactEmail" type="email"></div>
        <div class="field"><label>Phone</label><input name="phone" placeholder="+973 1700 0000"></div>
        <div class="field"><label>City</label><input name="city" value="Manama"></div>
        <div class="field"><label>Country</label><input name="country" value="Bahrain"></div>
      </div>
      <div class="field"><label>Description</label><textarea name="description"></textarea></div>
    </form>`,
    foot: html`<button class="btn" data-close>Cancel</button><button class="btn dark" data-ok>${icon('check')} Save company</button>`,
    onMount: (o, close) => {
      const form = $('#co-form', o);
      $('[data-ok]', o).addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        const { city, country, ...d } = formData(form);
        setLoading(btn, true);
        try { await api.post('/companies', { ...d, address: { city, country } }); toast('Company created (unverified).', { code: 201 }); close(true); } catch (err) { setLoading(btn, false); showFieldErrors(form, err); toastError(err); }
      });
    }
  });
}

/* ───────── Audit logs (administrator, read-only) ───────── */
const ACTIONS = ['', 'LOGIN_SUCCESS', 'LOGIN_FAILED', 'ACCESS_DENIED', 'APPLICATION_APPROVE', 'APPLICATION_STATUS_CHANGE', 'PASSWORD_CHANGE', 'USER_ROLE_CHANGE', 'USER_DEACTIVATE', 'COMPANY_VERIFY'];
export async function renderAudit({ el }) {
  const users = Object.fromEntries((await api.get('/users')).data.map((u) => [u._id, u]));
  mount(el, html`
    <div class="page-head">
      <div><h1>Audit trail</h1><p>Append-only: the API has no update or delete route for <span class="mono">audit_logs</span>, and its database user
        is not allowed to change or remove one. Sorted newest first using an index on <span class="mono">timestamp</span>.</p></div>
    </div>
    <div class="pills" id="act-filters" style="margin-bottom:22px">
      ${ACTIONS.map((a) => html`<button class="pill-filter ${a === '' ? 'active' : ''}" data-action-filter="${a}">${a ? pretty(a).toLowerCase() : 'All events'}</button>`)}
    </div>
    <div class="panel" id="audit-list"></div>`);
  const box = $('#audit-list', el);
  async function load(action = '') {
    const res = await api.get(`/audit-logs${qs({ action, limit: 60 })}`);
    mount(box, res.total ? html`<div class="vtl">${res.data.map((l, i) => {
      const u = users[l.userId];
      return html`<div class="vtl-item ${l.result === 'success' ? 'ok' : 'bad'}" style="--i:${i}">
        <div class="when">${dateTime(l.timestamp)} · ${l.entityType}${l.entityId ? ` …${String(l.entityId).slice(-6)}` : ''}</div>
        <div class="what">${pretty(l.action).toLowerCase()} ${status(l.result)}</div>
        <div class="detail">${u ? `${u.fullName} (${roleLabel(u.role)})` : l.userId ? `user …${String(l.userId).slice(-6)}` : 'unknown email'}${l.details && l.details.path ? ` · ${l.details.method} ${l.details.path}` : ''}</div>
      </div>`;
    })}</div>` : empty('No events for this filter.', 'activity'));
  }
  $$('#act-filters .pill-filter', el).forEach((b) => b.addEventListener('click', () => {
    $$('#act-filters .pill-filter', el).forEach((x) => x.classList.remove('active'));
    b.classList.add('active'); load(b.dataset.actionFilter);
  }));
  await load();
}
