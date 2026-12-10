import { api, qs } from '../api.js';
import { html, mount, $, $$, icon, status, date, ago, coverFor, openModal, formData, showFieldErrors, toast, toastError, setLoading, empty, skeleton, isoDay } from '../ui.js';

const STAFF = ['administrator', 'coordinator'];

export async function render(ctx) {
  const { el, user } = ctx;
  const staff = STAFF.includes(user.role);
  const state = { search: '', status: '' };
  // Students and supervisors receive verified companies only; used to show names instead of ids.
  const companies = (await api.get('/companies')).data;

  mount(el, html`
    <div class="page-head">
      <div><h1>${staff ? 'Opportunities' : 'Open opportunities'}</h1>
        <p>${staff ? 'Create, publish, edit and archive internships. Published records are archived instead of deleted to keep history.'
          : 'Only opportunities with status open and a deadline in the future are returned by the API for your role.'}</p></div>
      <div class="actions">
        <label class="search">${icon('search')}<input id="opp-search" placeholder="Search titles…" maxlength="50"><span class="kbd">regex-escaped</span></label>
        ${staff ? html`<button class="btn dark" data-act="new">${icon('plus')} New opportunity</button>` : ''}
      </div>
    </div>
    ${staff ? html`<div class="pills" id="opp-filters" style="margin-bottom:18px">
      ${['', 'draft', 'open', 'filled', 'closed'].map((s) => html`<button class="pill-filter ${s === '' ? 'active' : ''}" data-status="${s}"><span>Status:</span>${s || 'All'}</button>`)}
    </div>` : ''}
    <div id="opp-list">${skeleton(6, 230)}</div>`);

  const list = $('#opp-list', el);

  async function load() {
    const res = await api.get(`/opportunities${qs({ search: state.search, status: state.status, limit: 50 })}`);
    const byId = Object.fromEntries(companies.map((c) => [c._id, c.companyName]));
    if (!res.data.length) { mount(list, empty('No opportunities match.', 'briefcase')); return; }
    mount(list, html`<div class="cards">${res.data.map((o, i) => {
      const c = coverFor(o.companyId);
      return html`
      <article class="card" style="--i:${i};--cover:var(--${c});--cover-2:var(--${c}-2)">
        <div class="card-cover"><span class="cover-label">${byId[o.companyId] || 'company …' + String(o.companyId).slice(-4)}</span></div>
        <div class="card-sheet">
          <span class="notch-pill" title="availablePositions">${o.availablePositions} seat${o.availablePositions === 1 ? '' : 's'}</span>
          <div class="card-meta">${status(o.status)}<span class="sep"></span><span>closes ${ago(o.applicationDeadline)}</span></div>
          <h3>${o.title}</h3>
          <p>${o.description}</p>
          <div class="tags">${(o.requiredSkills || []).map((s) => html`<span class="tag">${s}</span>`)}</div>
          <div class="card-foot">
            <span class="muted" style="font-size:12px">${icon('clock')}</span>
            <span style="font-size:12px">${o.durationWeeks} wks · ${o.location}</span>
            <span class="spacer"></span>
            <span class="mono muted" style="font-size:11px">deadline ${date(o.applicationDeadline)}</span>
          </div>
          <div class="card-foot" style="border:0;padding-top:10px">
            ${user.role === 'student' ? html`<button class="btn dark sm" data-act="apply" data-id="${o._id}" data-title="${o.title}">${icon('send')} Apply</button>` : ''}
            ${staff ? html`
              <button class="btn sm" data-act="edit" data-id="${o._id}">${icon('edit')} Edit</button>
              ${o.status === 'draft' ? html`<button class="btn lime sm" data-act="publish" data-id="${o._id}" data-v="${o.version}">Publish</button>` : ''}
              <span class="spacer"></span>
              ${o.status !== 'closed' ? html`<button class="btn danger sm" data-act="delete" data-id="${o._id}" data-draft="${o.status === 'draft'}">${icon(o.status === 'draft' ? 'x' : 'archive')} ${o.status === 'draft' ? 'Delete' : 'Archive'}</button>` : ''}` : ''}
          </div>
        </div>
      </article>`;
    })}</div>`);
    list._data = res.data;
  }

  let t;
  $('#opp-search', el).addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => { state.search = e.target.value.trim(); load(); }, 250); });
  $$('#opp-filters .pill-filter', el).forEach((b) => b.addEventListener('click', () => {
    $$('#opp-filters .pill-filter', el).forEach((x) => x.classList.remove('active'));
    b.classList.add('active'); state.status = b.dataset.status; load();
  }));

  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = b.dataset.id;
    try {
      if (b.dataset.act === 'apply') await applyModal(id, b.dataset.title);
      if (b.dataset.act === 'new') { if (await editModal(null, companies)) load(); }
      if (b.dataset.act === 'edit') { if (await editModal(list._data.find((o) => o._id === id), companies)) load(); }
      if (b.dataset.act === 'publish') {
        setLoading(b, true);
        await api.patch(`/opportunities/${id}`, { status: 'open', version: Number(b.dataset.v) });
        toast('Opportunity published.', { code: 200 }); load();
      }
      if (b.dataset.act === 'delete') {
        const draft = b.dataset.draft === 'true';
        const ok = await openModal({
          title: draft ? 'Delete draft?' : 'Archive opportunity?',
          body: html`<div class="callout">${icon('info')}<div>${draft
            ? html`Drafts were never published, so <code>deleteOne</code> removes the document permanently.`
            : html`This opportunity is published, so the API sets <code>status: "closed"</code> instead of deleting it. Applications that reference it stay valid.`}</div></div>`,
          foot: html`<button class="btn" data-close>Cancel</button><button class="btn danger" data-ok>${draft ? 'Delete' : 'Archive'}</button>`,
          onMount: (o, close) => $('[data-ok]', o).addEventListener('click', () => close(true))
        });
        if (ok) { const r = await api.del(`/opportunities/${id}`); toast(r.message, { code: 200 }); load(); }
      }
    } catch (err) { setLoading(b, false); toastError(err); if (err.status === 409) load(); }
  });

  await load();
}

function applyModal(id, title) {
  return openModal({
    title: 'Apply for internship',
    subtitle: title,
    body: html`
      <form id="apply-form" novalidate>
        <div class="callout lime">${icon('lock')}<div>Your <code>studentId</code> is taken from your login token, never from this form.
          A unique index on <code>{ studentId, opportunityId }</code> rejects a second application, even a double-click.</div></div>
        <div class="field"><label>Cover letter <span class="mono">max 2000</span></label>
          <textarea name="coverLetter" maxlength="2000" placeholder="Why are you a good fit?"></textarea></div>
        <div class="field"><label>CV file name <span class="mono">.pdf or .docx</span></label>
          <input name="fileName" placeholder="cv_student.pdf"></div>
      </form>`,
    foot: html`<button class="btn" data-close>Cancel</button><button class="btn dark" data-ok>${icon('send')} Submit application</button>`,
    onMount: (o, close) => {
      const form = $('#apply-form', o);
      $('[data-ok]', o).addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        const d = formData(form);
        const body = { opportunityId: id, coverLetter: d.coverLetter };
        if (d.fileName) {
          body.documents = [{ fileName: d.fileName, contentType: d.fileName.toLowerCase().endsWith('.docx')
            ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/pdf' }];
        }
        setLoading(btn, true);
        try {
          await api.post('/applications', body);
          toast('Application submitted.', { code: 201 });
          close(true);
        } catch (err) {
          setLoading(btn, false);
          if (err.details) showFieldErrors(form, { details: err.details.map((x) => ({ ...x, field: x.field.startsWith('documents') ? 'fileName' : x.field })) });
          toastError(err);
        }
      });
    }
  });
}

function editModal(opp, companies) {
  const verified = companies.filter((c) => c.isVerified);
  return openModal({
    title: opp ? 'Edit opportunity' : 'New opportunity',
    subtitle: opp ? 'Only allow-listed fields are copied into the update.' : 'New opportunities start as draft unless you publish them.',
    wide: true,
    body: html`
      <form id="opp-form" novalidate>
        ${opp ? '' : html`<div class="field"><label>Company <span class="mono">verified only</span></label>
          <select name="companyId">${verified.map((c) => html`<option value="${c._id}">${c.companyName}</option>`)}</select></div>`}
        <div class="field"><label>Title</label><input name="title" value="${opp ? opp.title : ''}" maxlength="120"></div>
        <div class="field"><label>Description</label><textarea name="description" maxlength="3000">${opp ? opp.description : ''}</textarea></div>
        <div class="grid-3">
          <div class="field"><label>Location</label><input name="location" value="${opp ? opp.location : 'Manama / Hybrid'}"></div>
          <div class="field"><label>Duration (weeks)</label><input name="durationWeeks" type="number" min="1" max="52" value="${opp ? opp.durationWeeks : 12}"></div>
          <div class="field"><label>Positions</label><input name="availablePositions" type="number" min="0" max="100" value="${opp ? opp.availablePositions : 2}"></div>
        </div>
        <div class="grid-2">
          <div class="field"><label>Application deadline</label><input name="applicationDeadline" type="date" value="${opp ? isoDay(opp.applicationDeadline) : ''}"></div>
          <div class="field"><label>Status</label><select name="status">
            ${['draft', 'open', 'closed', 'filled'].map((s) => html`<option value="${s}" ${(opp ? opp.status : 'draft') === s ? 'selected' : ''}>${s}</option>`)}
          </select></div>
        </div>
        <div class="field"><label>Required skills <span class="mono">comma separated</span></label>
          <input name="requiredSkills" value="${opp ? (opp.requiredSkills || []).join(', ') : ''}" placeholder="MongoDB, Node.js"></div>
      </form>`,
    foot: html`<button class="btn" data-close>Cancel</button><button class="btn dark" data-ok>${icon('check')} Save</button>`,
    onMount: (o, close) => {
      const form = $('#opp-form', o);
      $('[data-ok]', o).addEventListener('click', async (e) => {
        const d = formData(form);
        d.requiredSkills = (d.requiredSkills || '').split(',').map((s) => s.trim()).filter(Boolean);
        ['durationWeeks', 'availablePositions'].forEach((k) => { if (d[k] !== undefined) d[k] = Number(d[k]); });
        const btn = e.currentTarget;
        setLoading(btn, true);
        try {
          if (opp) await api.patch(`/opportunities/${opp._id}`, { ...d, version: opp.version }); else await api.post('/opportunities', d);
          toast(opp ? 'Opportunity updated.' : 'Opportunity created.', { code: opp ? 200 : 201 });
          close(true);
        } catch (err) { setLoading(btn, false); showFieldErrors(form, err); toastError(err); if (err.status === 409) close(true); }
      });
    }
  });
}

