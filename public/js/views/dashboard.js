import { api } from '../api.js';
import { html, mount, icon, status, date, countUp, empty, pretty } from '../ui.js';

const folder = ({ href, color, ic, title, n, foot, tag, i }) => html`
  <a class="folder c-${color}" href="${href}" style="--i:${i}">
    <div class="folder-body">
      <div class="folder-top"><span class="folder-icon">${icon(ic)}</span><span class="folder-kebab">${tag}</span></div>
      <h3>${title}</h3>
      <div class="folder-foot"><span class="folder-num" data-count="${n}">0</span><small>${foot}</small></div>
    </div>
  </a>`;

export async function render(ctx) {
  const r = ctx.user.role;
  if (r === 'student') return student(ctx);
  if (r === 'administrator' || r === 'coordinator') return staff(ctx);
  return supervisor(ctx);
}

/* ───────── Student: journey timeline across collections ───────── */
async function student({ el, user }) {
  const [apps, pls] = await Promise.all([api.get('/applications/my'), api.get('/placements/my')]);
  // The current placement, or otherwise the most recent one.
  const placement = pls.data.find((p) => ['active', 'scheduled'].includes(p.status)) || pls.data[pls.data.length - 1];
  const reports = placement ? (await api.get(`/placements/${placement._id}/reports`)).data : [];
  let evaluation = null;
  if (placement) { try { evaluation = await api.get(`/evaluations/placement/${placement._id}`); } catch { /* 404 = none yet */ } }

  const count = (s) => apps.data.filter((a) => a.status === s).length;
  const steps = [
    { label: 'Profile', ic: 'user', done: true, note: 'students' },
    { label: 'Applied', ic: 'file', done: apps.total > 0, note: `${apps.total} application(s)` },
    { label: 'Under review', ic: 'eye', done: apps.data.some((a) => ['under_review', 'approved', 'rejected'].includes(a.status)), note: `${count('under_review')} in review` },
    { label: 'Approved', ic: 'check', done: count('approved') > 0, note: 'transaction commit' },
    { label: 'Placement', ic: 'folder', done: !!placement, note: placement ? pretty(placement.status) : 'not yet' },
    { label: 'Reports', ic: 'send', done: reports.length > 0, note: `${reports.filter((x) => x.status !== 'draft').length} submitted` },
    { label: 'Evaluation', ic: 'star', done: !!evaluation, note: evaluation ? `${evaluation.totalScore} / 100` : 'pending' }
  ];
  const lastDone = steps.map((s) => s.done).lastIndexOf(true);
  const progress = (lastDone / (steps.length - 1)) * 100;

  mount(el, html`
    <div class="page-head">
      <div><h1>Hello, ${user.fullName.split(' ')[0]}</h1>
        <p>Your internship journey, read live from the applications, placements, progress_reports and evaluations collections.</p></div>
      <div class="actions"><a class="btn dark" href="#/opportunities">${icon('search')} Browse opportunities</a></div>
    </div>

    <div class="panel" style="padding:8px 22px 18px">
      <div class="journey">
        <div class="journey-track" style="grid-template-columns:repeat(${steps.length},minmax(120px,1fr))">
          <div class="journey-line"><div class="progress" data-w="${progress}"></div></div>
          ${steps.map((s, i) => html`
            <div class="step ${s.done ? 'done' : ''} ${i === lastDone + 1 ? 'current' : ''}" style="--i:${i}">
              <div class="step-node">${icon(s.ic)}</div>
              <div class="step-branch"></div>
              <div class="step-card" style="--i:${i}"><b>${s.label}</b><span>${s.note}</span></div>
            </div>`)}
        </div>
      </div>
    </div>

    <div class="section-title"><h2>Folders</h2><span class="badge-count">4</span></div>
    <div class="folders">
      ${folder({ href: '#/applications', color: 'lavender', ic: 'file', title: 'Applications', n: apps.total, foot: `${count('pending')} pending`, tag: 'applications', i: 0 })}
      ${folder({ href: '#/placements', color: 'sky', ic: 'folder', title: 'Placement', n: pls.total, foot: placement ? pretty(placement.status) : 'none yet', tag: 'placements', i: 1 })}
      ${folder({ href: '#/placements', color: 'peach', ic: 'send', title: 'Progress Reports', n: reports.length, foot: 'weekly', tag: 'progress_reports', i: 2 })}
      ${folder({ href: '#/opportunities', color: 'mint', ic: 'briefcase', title: 'Open Opportunities', n: (await api.get('/opportunities?limit=1')).total, foot: 'before deadline', tag: 'opportunities', i: 3 })}
    </div>

    <div class="section-title"><h2>Recent applications</h2></div>
    ${apps.total ? html`<div class="table-wrap"><table>
      <thead><tr><th>Opportunity</th><th>Company</th><th>Submitted</th><th>Status</th></tr></thead>
      <tbody>${apps.data.slice(0, 5).map((a, i) => html`<tr style="--i:${i}">
        <td>${a.opportunity ? a.opportunity.title : '—'}</td><td>${a.opportunity ? a.opportunity.companyName : '—'}</td>
        <td>${date(a.applicationDate)}</td><td>${status(a.status)}</td></tr>`)}</tbody></table></div>`
    : empty('You have not applied yet.', 'file')}`);
  countUp(el);
}

/* ───────── Administrator / coordinator: analytics from /api/stats/overview ───────── */
const APP_COLORS = { pending: 'butter-2', under_review: 'sky-2', approved: 'mint-2', rejected: 'rose-2', withdrawn: 'stone-2' };

async function staff({ el, user }) {
  const s = await api.get('/stats/overview');
  const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  const appTotal = sum(s.applications);
  const pending = (s.applications.pending || 0) + (s.applications.under_review || 0);
  const maxTop = Math.max(1, ...s.topCompanies.map((c) => c.applications));
  const ev = s.evaluations;

  mount(el, html`
    <div class="page-head">
      <div><h1>Overview</h1>
        <p>Aggregated with <span class="mono">$group</span>, <span class="mono">$lookup</span> and <span class="mono">$avg</span> pipelines,
          no separate data warehouse needed at this scale.</p></div>
      <div class="actions">
        <a class="btn" href="#/applications">${icon('file')} Review queue</a>
        ${user.role === 'administrator' ? html`<a class="btn dark" href="#/audit">${icon('activity')} Audit trail</a>` : html`<a class="btn dark" href="#/lab">${icon('flask')} Concurrency Lab</a>`}
      </div>
    </div>

    <div class="folders">
      ${folder({ href: '#/applications', color: 'lavender', ic: 'file', title: 'Applications', n: appTotal, foot: `${pending} awaiting decision`, tag: 'applications', i: 0 })}
      ${folder({ href: '#/opportunities', color: 'mint', ic: 'briefcase', title: 'Opportunities', n: sum(s.opportunities), foot: `${s.opportunities.open || 0} open`, tag: 'opportunities', i: 1 })}
      ${folder({ href: '#/placements', color: 'sky', ic: 'folder', title: 'Placements', n: sum(s.placements), foot: `${s.placements.active || 0} active`, tag: 'placements', i: 2 })}
      ${folder({ href: '#/companies', color: 'peach', ic: 'building', title: 'Companies', n: s.totals.companies, foot: `${s.totals.students} students`, tag: 'companies', i: 3 })}
    </div>

    <div class="two-col" style="margin-top:22px">
      <div class="panel">
        <h3>Application pipeline</h3>
        <div class="stack-bar">${Object.entries(APP_COLORS).map(([k, c]) => html`<span style="background:var(--${c})" data-w="${appTotal ? ((s.applications[k] || 0) / appTotal) * 100 : 0}"></span>`)}</div>
        <div class="legend">${Object.entries(APP_COLORS).map(([k, c]) => html`<span><i style="background:var(--${c})"></i>${pretty(k)} <b class="mono">${s.applications[k] || 0}</b></span>`)}</div>
        <h3 style="margin-top:24px">Most applied-to companies</h3>
        <div class="bar-list">
          ${s.topCompanies.length ? s.topCompanies.map((c, i) => html`
            <div class="bar-row"><span>${c.companyName || 'Unknown'}</span>
              <div class="bar-track"><div class="bar-fill" style="--i:${i}" data-w="${(c.applications / maxTop) * 100}"></div></div>
              <span class="n">${c.applications}</span></div>`) : empty('No applications yet.')}
        </div>
      </div>
      <div class="panel">
        <h3>Average evaluation</h3>
        <div style="display:flex;gap:20px;align-items:center">
          <div class="ring" data-p="${ev.total || 0}"><b data-count="${ev.total || 0}">0</b></div>
          <div><div class="mono muted" style="font-size:12px">${ev.count} submitted evaluations</div>
            <div style="font-size:13px;margin-top:6px;color:var(--muted)">Mean of technical, communication and professionalism scores (0–100).</div></div>
        </div>
        <div class="score-grid" style="grid-template-columns:1fr">
          ${[['Technical', ev.technical], ['Communication', ev.communication], ['Professionalism', ev.professionalism]].map(([k, v]) => html`
            <div class="score"><small>${k}</small> <b style="float:right;font-size:15px" class="mono">${v ?? '—'}</b>
              <div class="meter"><span data-w="${v || 0}"></span></div></div>`)}
        </div>
      </div>
    </div>

    <div class="section-title"><h2>Placements by status</h2></div>
    <div class="stats">
      ${['scheduled', 'active', 'completed', 'terminated'].map((k, i) => html`
        <div class="stat" style="--i:${i}"><small>${status(k)}</small><div class="big" data-count="${s.placements[k] || 0}">0</div></div>`)}
    </div>`);
  countUp(el);
}

/* ───────── Supervisors: assigned / monitored placements ───────── */
async function supervisor({ el, user }) {
  const isCompany = user.role === 'company_supervisor';
  const list = await api.get(isCompany ? '/placements/my' : '/placements');
  const by = (s) => list.data.filter((p) => p.status === s).length;
  mount(el, html`
    <div class="page-head">
      <div><h1>Hello, ${user.fullName.replace(/^Dr\. /, '').split(' ')[0]}</h1>
        <p>${isCompany ? 'Placements assigned to you. Activate them, review weekly reports and submit the final evaluation.'
          : 'The students assigned to you. Open a placement to read its progress reports and leave academic feedback.'}</p></div>
    </div>
    <div class="folders">
      ${['scheduled', 'active', 'completed', 'terminated'].map((s, i) => folder({
        href: '#/placements', color: ['sky', 'butter', 'mint', 'rose'][i], ic: ['clock', 'zap', 'check', 'x'][i],
        title: pretty(s), n: by(s), foot: 'placements', tag: s, i
      }))}
    </div>
    <div class="section-title"><h2>${isCompany ? 'Your interns' : 'Placements'}</h2><span class="badge-count">${list.total}</span></div>
    ${list.total ? html`<div class="table-wrap"><table>
      <thead><tr><th>Student</th><th>Company</th><th>Period</th><th>Status</th><th></th></tr></thead>
      <tbody>${list.data.slice(0, 8).map((p, i) => html`<tr style="--i:${i}">
        <td>${p.student ? p.student.fullName : '—'}<span class="sub mono">${p.student ? p.student.studentNumber : ''}</span></td>
        <td>${p.company ? p.company.companyName : '—'}</td><td>${date(p.startDate)} → ${date(p.endDate)}</td>
        <td>${status(p.status)}</td><td class="row-actions"><a class="btn sm" href="#/placements/${p._id}">Open ${icon('arrow')}</a></td></tr>`)}
      </tbody></table></div>` : empty('No placements yet.')}`);
  countUp(el);
}
