import { api, qs } from '../api.js';
import { html, mount, $, $$, icon, status, date, ago, openModal, formData, showFieldErrors, toast, toastError, setLoading, empty, pretty } from '../ui.js';

const STATUSES = ['pending', 'under_review', 'approved', 'rejected', 'withdrawn'];

export async function render(ctx) {
  return ctx.user.role === 'student' ? studentView(ctx) : staffView(ctx);
}

/* ───────── Student: own applications (ownership filter on studentId) ───────── */
async function studentView({ el }) {
  async function load() {
    const res = await api.get('/applications/my');
    mount(el, html`
      <div class="page-head">
        <div><h1>My applications</h1>
          <p>The API filters by the <span class="mono">studentId</span> in your token, so you can never see another student's records.
            Withdrawing keeps the record (soft delete) and increments its version.</p></div>
        <div class="actions"><a class="btn dark" href="#/opportunities">${icon('plus')} New application</a></div>
      </div>
      ${res.total ? html`<div class="cards">${res.data.map((a, i) => {
        const o = a.opportunity || {};
        const steps = ['pending', 'under_review', a.status === 'rejected' ? 'rejected' : a.status === 'withdrawn' ? 'withdrawn' : 'approved'];
        const reached = a.status === 'pending' ? 0 : a.status === 'under_review' ? 1 : 2;
        return html`
        <article class="card" style="--i:${i};--cover:var(--${a.status === 'approved' ? 'mint' : a.status === 'rejected' ? 'rose' : a.status === 'withdrawn' ? 'stone' : 'lavender'});--cover-2:var(--${a.status === 'approved' ? 'mint-2' : a.status === 'rejected' ? 'rose-2' : a.status === 'withdrawn' ? 'stone-2' : 'lavender-2'})">
          <div class="card-cover"><span class="cover-label">${o.companyName || 'company'}</span></div>
          <div class="card-sheet">
            <div class="card-meta"><span>${ago(a.applicationDate)}</span><span class="sep"></span>${status(a.status)}</div>
            <h3>${o.title || 'Opportunity'}</h3>
            <p>${a.coverLetter || 'No cover letter.'}</p>
            <div class="vtl" style="margin:14px 0 0">
              ${steps.map((s, k) => html`<div class="vtl-item ${k <= reached ? (s === 'rejected' ? 'bad' : 'ok') : ''}" style="--i:${k};padding-bottom:10px">
                <div class="what" style="font-size:13px">${pretty(s)}</div></div>`)}
            </div>
            <div class="card-foot">
              <span class="ver" title="version field used for optimistic locking">v${a.version}</span>
              ${(a.documents || []).map((d) => html`<span class="tag">${icon('file')} ${d.fileName}</span>`)}
              <span class="spacer"></span>
              ${['pending', 'under_review'].includes(a.status) ? html`<button class="btn danger sm" data-withdraw="${a._id}">Withdraw</button>` : ''}
            </div>
          </div>
        </article>`;
      })}</div>` : empty('No applications yet. Browse opportunities to apply.', 'file')}`);
  }
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-withdraw]');
    if (!b) return;
    setLoading(b, true);
    try { await api.patch(`/applications/${b.dataset.withdraw}/withdraw`); toast('Application withdrawn.', { code: 200 }); load(); } catch (err) { setLoading(b, false); toastError(err); }
  });
  await load();
}

/* ───────── Staff: review queue with optimistic locking and the approve transaction ───────── */
async function staffView({ el }) {
  const state = { status: 'pending' };
  mount(el, html`
    <div class="page-head">
      <div><h1>Applications</h1>
        <p>Each decision sends the <span class="mono">version</span> you loaded. If another coordinator changed the application first,
          the API answers <span class="mono">409</span> instead of overwriting their decision.</p></div>
    </div>
    <div class="pills" id="app-filters" style="margin-bottom:18px">
      ${['', ...STATUSES].map((s) => html`<button class="pill-filter ${s === state.status ? 'active' : ''}" data-status="${s}"><span>Status:</span>${s ? pretty(s) : 'All'}</button>`)}
    </div>
    <div id="app-table"></div>`);

  const box = $('#app-table', el);
  let rows = [];
  async function load() {
    const res = await api.get(`/applications${qs({ status: state.status, limit: 100 })}`);
    rows = res.data;
    mount(box, res.total ? html`<div class="table-wrap"><table>
      <thead><tr><th>Student</th><th>Opportunity</th><th>Submitted</th><th>Version</th><th>Status</th><th style="text-align:right">Decision</th></tr></thead>
      <tbody>${rows.map((a, i) => {
        const open = ['pending', 'under_review'].includes(a.status);
        return html`<tr style="--i:${i}">
          <td>${a.student ? a.student.fullName : '—'}<span class="sub mono">${a.student ? a.student.studentNumber : ''}</span></td>
          <td>${a.opportunity ? a.opportunity.title : '—'}<span class="sub">${a.opportunity ? `${a.opportunity.companyName} · ${a.opportunity.availablePositions} seat(s) left` : ''}</span></td>
          <td>${date(a.applicationDate)}</td>
          <td><span class="ver">v${a.version}</span></td>
          <td>${status(a.status)}</td>
          <td><div class="row-actions">${open ? html`
            ${a.status === 'pending' ? html`<button class="btn sm" data-act="review" data-id="${a._id}">${icon('eye')} Review</button>` : ''}
            <button class="btn danger sm" data-act="reject" data-id="${a._id}">Reject</button>
            <button class="btn lime sm" data-act="approve" data-id="${a._id}">${icon('check')} Approve</button>`
            : html`<span class="muted mono" style="font-size:11px">final</span>`}</div></td>
        </tr>`;
      })}</tbody></table></div>` : empty('No applications with this status.', 'file'));
  }

  $$('#app-filters .pill-filter', el).forEach((b) => b.addEventListener('click', () => {
    $$('#app-filters .pill-filter', el).forEach((x) => x.classList.remove('active'));
    b.classList.add('active'); state.status = b.dataset.status; load();
  }));

  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const a = rows.find((r) => r._id === b.dataset.id);
    try {
      if (b.dataset.act === 'approve') { if (await approveModal(a)) load(); return; }
      setLoading(b, true);
      const next = b.dataset.act === 'review' ? 'under_review' : 'rejected';
      await api.patch(`/applications/${a._id}/status`, { status: next, version: a.version });
      toast(`Application moved to ${pretty(next)} (v${a.version} → v${a.version + 1}).`, { code: 200 });
      load();
    } catch (err) {
      setLoading(b, false); toastError(err);
      if (err.status === 409) load(); // reload so the coordinator sees the newer version
    }
  });
  await load();
}

async function approveModal(a) {
  const [sups, academics] = await Promise.all([
    api.get('/users/supervisors?role=company_supervisor').then((r) => r.data.filter((s) => a.opportunity && s.companyId === a.opportunity.companyId)),
    api.get('/users/supervisors?role=academic_supervisor').then((r) => r.data)
  ]);
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth() + 1, 1);
  const end = new Date(start.getFullYear(), start.getMonth() + 3, 0);
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return openModal({
    title: 'Approve application',
    subtitle: `${a.student ? a.student.fullName : ''} · ${a.opportunity ? a.opportunity.title : ''}`,
    wide: true,
    body: html`
      <div class="callout lime">${icon('zap')}<div>
        Runs as <b>one multi-document ACID transaction</b> (snapshot read concern, majority write concern):<br>
        <code>applications</code> → approved &nbsp;·&nbsp; <code>internship_opportunities</code> → availablePositions − 1
        &nbsp;·&nbsp; <code>placements</code> → insert &nbsp;·&nbsp; <code>audit_logs</code> → insert.
        If any step fails, all of them are rolled back.</div></div>
      <form id="approve-form" novalidate>
        <div class="field"><label>Company supervisor <span class="mono">${a.opportunity ? a.opportunity.companyName : ''}</span></label>
          <select name="supervisorId">${sups.map((s) => html`<option value="${s._id}">${s.fullName} · ${s.email}</option>`)}</select>
          ${sups.length ? '' : html`<span class="err">This company has no supervisor account yet. An administrator can create one.</span>`}</div>
        <div class="field"><label>Academic supervisor <span class="mono">placements.academicSupervisorId</span></label>
          <select name="academicSupervisorId">${academics.map((s) => html`<option value="${s._id}">${s.fullName} · ${s.email}</option>`)}</select></div>
        <div class="grid-2">
          <div class="field"><label>Start date</label><input type="date" name="startDate" value="${iso(start)}"></div>
          <div class="field"><label>End date</label><input type="date" name="endDate" value="${iso(end)}"></div>
        </div>
        <p class="help">Sending <span class="mono">version: ${a.version}</span>. Seats left now: <b>${a.opportunity ? a.opportunity.availablePositions : '?'}</b>.</p>
      </form>`,
    foot: html`<button class="btn" data-close>Cancel</button><button class="btn dark" data-ok>${icon('check')} Approve &amp; create placement</button>`,
    onMount: (o, close) => {
      const form = $('#approve-form', o);
      $('[data-ok]', o).addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        setLoading(btn, true);
        try {
          const r = await api.post(`/applications/${a._id}/approve`, { ...formData(form), version: a.version });
          toast(`Committed. Seats left: ${r.opportunity.availablePositions} (${r.opportunity.status}).`, { code: 201 });
          close(true);
        } catch (err) {
          setLoading(btn, false); showFieldErrors(form, err); toastError(err);
          if (err.status === 409) close(true);
        }
      });
    }
  });
}
