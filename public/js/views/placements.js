import { api, qs } from '../api.js';
import { html, raw, mount, $, $$, icon, status, date, dateTime, avatar, openModal, formData, showFieldErrors, toast, toastError, setLoading, empty, pretty, countUp } from '../ui.js';

const STATUSES = ['scheduled', 'active', 'completed', 'terminated'];
const NEXT = { scheduled: ['active', 'terminated'], active: ['completed', 'terminated'], completed: [], terminated: [] }; // same rule as the API

/* ───────── List ───────── */
export async function renderList(ctx) {
  const { el, user } = ctx;
  const mine = ['student', 'company_supervisor'].includes(user.role);
  if (user.role === 'student') {
    // A student normally has one placement: go straight to it.
    const res = await api.get('/placements/my');
    if (res.total === 1) { location.replace(`#/placements/${res.data[0]._id}`); return; }
  }
  const state = { status: '' };
  mount(el, html`
    <div class="page-head">
      <div><h1>${user.role === 'company_supervisor' ? 'Assigned placements' : user.role === 'student' ? 'My placements' : 'Placements'}</h1>
        <p>${mine ? 'Filtered on the server by your id: other users’ placements return 404.'
          : user.role === 'academic_supervisor' ? 'Only the students assigned to you: the API filters by your id.'
          : 'Every placement was created by the approve transaction, so each one points to an approved application.'}</p></div>
    </div>
    ${mine ? '' : html`<div class="pills" id="pl-filters" style="margin-bottom:18px">
      ${['', ...STATUSES].map((s) => html`<button class="pill-filter ${s === '' ? 'active' : ''}" data-status="${s}"><span>Status:</span>${s || 'All'}</button>`)}</div>`}
    <div id="pl-list"></div>`);
  const box = $('#pl-list', el);

  async function load() {
    const res = await api.get(mine ? '/placements/my' : `/placements${qs({ status: state.status })}`);
    mount(box, res.total ? html`<div class="folders">${res.data.map((p, i) => html`
      <a class="folder c-${{ scheduled: 'sky', active: 'butter', completed: 'mint', terminated: 'rose' }[p.status]}" href="#/placements/${p._id}" style="--i:${i}">
        <div class="folder-body">
          <div class="folder-top"><span class="folder-icon">${icon('folder')}</span><span class="folder-kebab">${p.status}</span></div>
          <h3>${p.student ? p.student.fullName : 'Student'}</h3>
          <div class="muted" style="font-size:12.5px;margin-top:4px">${p.company ? p.company.companyName : ''}</div>
          <div class="folder-foot"><small>${date(p.startDate)} → ${date(p.endDate)}</small><small class="mono">${p.student ? p.student.studentNumber : ''}</small></div>
        </div>
      </a>`)}</div>` : empty('No placements found.'));
  }
  $$('#pl-filters .pill-filter', el).forEach((b) => b.addEventListener('click', () => {
    $$('#pl-filters .pill-filter', el).forEach((x) => x.classList.remove('active'));
    b.classList.add('active'); state.status = b.dataset.status; load();
  }));
  await load();
}

/* ───────── Detail: placement + progress reports + evaluation ───────── */
export async function renderDetail(ctx) {
  const { el, user, params: [id] } = ctx;
  const [p, reports] = await Promise.all([api.get(`/placements/${id}`), api.get(`/placements/${id}/reports`)]);
  let evaluation = null;
  try { evaluation = await api.get(`/evaluations/placement/${id}`); } catch (err) { if (err.status !== 404) throw err; }

  const r = user.role;
  const isOwner = r === 'student';
  const isAssignedCompany = r === 'company_supervisor';
  const canFeedback = r === 'academic_supervisor' || isAssignedCompany;
  const canSetStatus = ['administrator', 'coordinator'].includes(r) || isAssignedCompany;
  const statusChoices = NEXT[p.status].filter((s) => !isAssignedCompany || s !== 'terminated');
  const days = Math.max(1, (new Date(p.endDate) - new Date(p.startDate)) / 864e5);
  const elapsed = Math.min(100, Math.max(0, ((Date.now() - new Date(p.startDate)) / 864e5 / days) * 100));
  const studentName = p.student ? p.student.fullName : 'Student';

  mount(el, html`
    <a href="#/placements" class="btn sm" style="margin-bottom:16px">← Back</a>
    <section class="hero">
      ${avatar(studentName, 'student')}
      <div>
        <div class="muted mono" style="font-size:11px">placements / ${p._id}</div>
        <h1>${studentName}</h1>
        <div style="margin-top:6px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">${status(p.status)}
          <span class="muted">${p.company ? p.company.companyName : ''} · supervised by ${p.supervisor ? p.supervisor.fullName : '—'} (company) and ${p.academicSupervisor ? p.academicSupervisor.fullName : '—'} (academic)</span></div>
      </div>
      <div class="facts">
        <div class="fact"><small>Start</small><b>${date(p.startDate)}</b></div>
        <div class="fact"><small>End</small><b>${date(p.endDate)}</b></div>
        <div class="fact"><small>Reports</small><b data-count="${reports.total}">0</b></div>
        <div class="fact"><small>Score</small><b>${evaluation ? evaluation.totalScore : '—'}</b></div>
      </div>
    </section>

    <div class="panel" style="margin-bottom:22px">
      <div style="display:flex;justify-content:space-between;font-size:12px" class="muted"><span>Internship timeline</span><span class="mono">${Math.round(elapsed)}% elapsed</span></div>
      <div class="bar-track" style="height:12px;margin-top:8px"><div class="bar-fill" data-w="${elapsed}" style="background:linear-gradient(90deg,var(--peach-2),var(--teal))"></div></div>
      ${canSetStatus ? html`<div style="display:flex;gap:8px;align-items:center;margin-top:16px;flex-wrap:wrap">
        <span class="muted" style="font-size:12.5px">${statusChoices.length ? 'Change status to:' : `This placement is ${p.status}, which is final.`}</span>
        ${statusChoices.map((s) => html`<button class="pill-filter" data-set-status="${s}">${s}</button>`)}
      </div>` : ''}
    </div>

    <div class="two-col">
      <div>
        <div class="section-title" style="margin-top:0"><h2>Progress reports</h2><span class="badge-count">${reports.total}</span>
          ${isOwner && p.status === 'active' ? html`<button class="btn dark sm" style="margin-left:auto" data-act="new-report">${icon('plus')} New report</button>` : ''}</div>
        ${isOwner && p.status !== 'active' ? html`<div class="callout">${icon('info')}<div>Reports can be submitted once the placement is <b>active</b> (business rule enforced by the API).</div></div>` : ''}
        ${reports.total ? reports.data.map((rep, i) => html`
          <article class="report-card" style="--i:${i}">
            <header><h4>${rep.reportPeriod}</h4>${status(rep.status)}<span class="muted mono" style="margin-left:auto;font-size:11px">${rep.status === 'draft' ? 'only you can see this' : dateTime(rep.submittedAt)}</span></header>
            <div style="font-size:13.5px;line-height:1.5">${rep.activities}</div>
            ${rep.challenges ? html`<div class="muted" style="font-size:12.5px;margin-top:6px"><b>Challenges:</b> ${rep.challenges}</div>` : ''}
            <div class="tags">${(rep.skillsLearned || []).map((s) => html`<span class="tag">${s}</span>`)}</div>
            ${rep.feedback ? html`<div class="feedback"><b>supervisor feedback</b>${rep.feedback}</div>` : ''}
            ${isOwner && ['draft', 'returned'].includes(rep.status) ? html`<div style="margin-top:10px"><button class="btn sm" data-act="edit-report" data-id="${rep._id}">${icon('edit')} ${rep.status === 'draft' ? 'Edit or submit' : 'Correct and submit again'}</button></div>` : ''}
            ${canFeedback && ['submitted', 'reviewed'].includes(rep.status) ? html`<div style="margin-top:10px"><button class="btn sm" data-act="feedback" data-id="${rep._id}">${icon('edit')} ${rep.feedback ? 'Update' : 'Give'} feedback</button></div>` : ''}
          </article>`) : empty('No progress reports yet.', 'send')}
      </div>
      <div>
        <div class="section-title" style="margin-top:0"><h2>Final evaluation</h2></div>
        ${evaluation ? html`
          <div class="panel">
            <div style="display:flex;align-items:center;gap:18px">
              <div class="ring" data-p="${evaluation.totalScore}"><b data-count="${evaluation.totalScore}">0</b></div>
              <div>${status(evaluation.status)}<div class="muted" style="font-size:12px;margin-top:6px">${dateTime(evaluation.submittedAt)}</div></div>
            </div>
            <div class="score-grid">
              ${[['Technical', evaluation.technicalSkillsScore], ['Communication', evaluation.communicationScore], ['Professional', evaluation.professionalismScore]].map(([k, v]) => html`
                <div class="score"><small>${k}</small><br><b>${v}</b><div class="meter"><span data-w="${v}"></span></div></div>`)}
            </div>
            <div style="font-size:13.5px;line-height:1.5">${evaluation.overallComments}</div>
            ${isAssignedCompany && evaluation.status === 'draft' ? html`<div style="margin-top:14px"><button class="btn dark sm" data-act="evaluate">${icon('edit')} Edit or submit</button></div>` : ''}
          </div>`
        : isAssignedCompany && ['active', 'completed'].includes(p.status)
          ? html`<div class="panel"><p class="muted" style="margin-top:0">Scores are validated twice: by express-validator (0–100 integers) and by the <span class="mono">$jsonSchema</span> on <span class="mono">evaluations</span>.</p>
              <button class="btn dark" data-act="evaluate">${icon('star')} Write evaluation</button></div>`
          : empty(isOwner ? 'Your supervisor has not submitted an evaluation yet.' : r === 'academic_supervisor' ? 'Final evaluations are shared between the company, the student and the coordinator.' : 'No evaluation yet. Only the assigned company supervisor can evaluate an active or completed placement.', 'star')}
      </div>
    </div>`);
  countUp(el);

  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act],[data-set-status]');
    if (!b) return;
    try {
      if (b.dataset.setStatus) {
        if (b.dataset.setStatus === p.status) return;
        setLoading(b, true);
        await api.patch(`/placements/${id}/status`, { status: b.dataset.setStatus });
        toast(`Placement set to ${b.dataset.setStatus}.`, { code: 200 });
        return ctx.refresh();
      }
      if (b.dataset.act === 'new-report' && await reportModal(id)) ctx.refresh();
      if (b.dataset.act === 'edit-report' && await reportModal(id, reports.data.find((x) => x._id === b.dataset.id))) ctx.refresh();
      if (b.dataset.act === 'feedback' && await feedbackModal(reports.data.find((x) => x._id === b.dataset.id))) ctx.refresh();
      if (b.dataset.act === 'evaluate' && await evaluationModal(id, studentName, evaluation)) ctx.refresh();
    } catch (err) { setLoading(b, false); toastError(err); if (err.status === 409) ctx.refresh(); }
  });
}

function submitter(formSel, send, okMsg, code = 201) {
  return (o, close) => {
    const form = $(formSel, o);
    $('[data-ok]', o).addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      setLoading(btn, true);
      try { await send(formData(form), form); toast(okMsg, { code }); close(true); } catch (err) { setLoading(btn, false); showFieldErrors(form, err); toastError(err); }
    });
  };
}

// Creates a report, or edits one that is still a draft or was returned by the supervisor.
function reportModal(placementId, rep) {
  const body = (d) => ({ ...d, challenges: d.challenges || '', skillsLearned: (d.skillsLearned || '').split(',').map((s) => s.trim()).filter(Boolean) });
  const returned = rep && rep.status === 'returned';
  return openModal({
    title: rep ? 'Edit progress report' : 'New progress report',
    subtitle: returned ? `Supervisor: ${rep.feedback}` : 'Stored in progress_reports, indexed by { placementId, submittedAt }.', wide: true,
    body: html`<form id="rep-form" novalidate>
      <div class="grid-2">
        <div class="field"><label>Reporting period</label><input name="reportPeriod" placeholder="Week 3" value="${rep ? rep.reportPeriod : ''}"></div>
        <div class="field"><label>Save as</label><select name="status"><option value="submitted">submitted</option>${returned ? '' : html`<option value="draft">draft</option>`}</select></div>
      </div>
      <div class="field"><label>Activities <span class="mono">min 10 chars</span></label><textarea name="activities">${rep ? rep.activities : ''}</textarea></div>
      <div class="field"><label>Challenges</label><textarea name="challenges" style="min-height:70px">${rep ? rep.challenges : ''}</textarea></div>
      <div class="field"><label>Skills learned <span class="mono">comma separated</span></label><input name="skillsLearned" placeholder="Aggregation pipelines, Code review" value="${rep ? (rep.skillsLearned || []).join(', ') : ''}"></div>
    </form>`,
    foot: html`<button class="btn" data-close>Cancel</button><button class="btn dark" data-ok>${icon('send')} Save report</button>`,
    onMount: submitter('#rep-form', (d) => (rep ? api.patch(`/progress-reports/${rep._id}`, body(d)) : api.post('/progress-reports', { ...body(d), placementId })),
      'Progress report saved.', rep ? 200 : 201)
  });
}

function feedbackModal(rep) {
  return openModal({
    title: 'Supervisor feedback', subtitle: rep.reportPeriod,
    body: html`<form id="fb-form" novalidate>
      <div class="field"><label>Decision</label><select name="status"><option value="reviewed">reviewed</option><option value="returned">returned to student</option></select></div>
      <div class="field"><label>Feedback</label><textarea name="feedback">${rep.feedback || ''}</textarea></div>
    </form>`,
    foot: html`<button class="btn" data-close>Cancel</button><button class="btn dark" data-ok>${icon('check')} Save feedback</button>`,
    onMount: submitter('#fb-form', (d) => api.patch(`/progress-reports/${rep._id}/feedback`, d), 'Feedback saved.', 200)
  });
}

function evaluationModal(placementId, name, draft) {
  const slider = (n, label) => html`<div class="field"><label>${label}</label>
    <div class="range"><input type="range" name="${n}" min="0" max="100" value="${draft ? draft[n] : 80}"><output>${draft ? draft[n] : 80}</output></div></div>`;
  return openModal({
    title: 'Final evaluation', subtitle: name,
    body: html`<form id="ev-form" novalidate>
      ${slider('technicalSkillsScore', 'Technical skills')}${slider('communicationScore', 'Communication')}${slider('professionalismScore', 'Professionalism')}
      <div class="callout">${icon('info')}<div>The API computes <code>totalScore</code> as the mean of the three scores. A unique index allows only one evaluation per placement.</div></div>
      <div class="field"><label>Overall comments</label><textarea name="overallComments">${draft ? draft.overallComments : ''}</textarea></div>
      <div class="field"><label>Save as</label><select name="status"><option value="submitted">submitted (final)</option><option value="draft">draft (only you can see it)</option></select></div>
    </form>`,
    foot: html`<button class="btn" data-close>Cancel</button><button class="btn dark" data-ok>${icon('star')} Save evaluation</button>`,
    onMount: (o, close) => {
      $$('input[type=range]', o).forEach((r) => r.addEventListener('input', () => { r.nextElementSibling.value = r.value; }));
      submitter('#ev-form', (d) => {
        const body = { overallComments: d.overallComments, status: d.status,
          technicalSkillsScore: Number(d.technicalSkillsScore), communicationScore: Number(d.communicationScore), professionalismScore: Number(d.professionalismScore) };
        return draft ? api.patch(`/evaluations/${draft._id}`, body) : api.post('/evaluations', { ...body, placementId });
      }, 'Evaluation saved.', draft ? 200 : 201)(o, close);
    }
  });
}
