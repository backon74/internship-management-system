// Company desk: a company supervisor posts and manages internships for the company linked to their account.
// The API ignores any companyId sent from here and uses users.companyId instead (ownership check).
import { api } from '../api.js';
import { html, mount, $, icon, status, date, isoDay, formData, showFieldErrors, toast, toastError, setLoading, empty, openModal } from '../ui.js';

const blank = () => {
  const d = new Date(); d.setMonth(d.getMonth() + 1);
  return { title: '', description: '', location: 'Manama / Hybrid', durationWeeks: 12, availablePositions: 2, applicationDeadline: isoDay(d), requiredSkills: [] };
};

export async function render({ el }) {
  let company;
  try { company = await api.get('/companies/mine'); } catch (err) {
    mount(el, empty(err.message, 'building')); return;
  }
  let editing = null; // the posting being edited, or null for a new one
  let rows = [];

  mount(el, html`
    <section class="dossier">
      <div class="dossier-tab"><span class="hand">${company.companyName}</span></div>
      <div class="dossier-body">
        <span class="clip" aria-hidden="true"></span>
        <div class="label-strip mono">COMPANY_FILE // ${String(company._id).slice(-4).toUpperCase()}</div>
        <h1 class="display">${company.companyName}</h1>
        <p>${company.industry} · ${company.address && company.address.city ? company.address.city : ''} · ${company.contactEmail}</p>
        <div class="stamp ${company.isVerified ? '' : 'stamp-bad'}">${company.isVerified ? 'Verified' : 'Not verified'}</div>
        ${company.isVerified ? '' : html`<div class="callout" style="margin-top:14px">${icon('lock')}<div>An administrator must verify the company before it can post. The API answers <code>400</code> until then.</div></div>`}
      </div>
    </section>

    <div class="section-title"><h2>New posting</h2><span class="kicker mono" id="mode">CODE_NEW //</span></div>
    <div class="composer">
      <form id="post-form" class="sheet" novalidate>
        <div class="field"><label>Title</label><input name="title" maxlength="120" placeholder="Backend Developer Intern"></div>
        <div class="field"><label>Description <span class="mono">10–3000 chars</span></label><textarea name="description" maxlength="3000" placeholder="What will the intern work on?"></textarea></div>
        <div class="grid-3">
          <div class="field"><label>Location</label><input name="location"></div>
          <div class="field"><label>Weeks</label><input name="durationWeeks" type="number" min="1" max="52"></div>
          <div class="field"><label>Seats</label><input name="availablePositions" type="number" min="0" max="100"></div>
        </div>
        <div class="grid-2">
          <div class="field"><label>Deadline</label><input name="applicationDeadline" type="date"></div>
          <div class="field"><label>Skills <span class="mono">comma separated</span></label><input name="requiredSkills" placeholder="Node.js, MongoDB"></div>
        </div>
        <div class="composer-actions">
          <button type="button" class="btn" data-save="draft">${icon('archive')} Save as draft</button>
          <button type="button" class="btn dark" data-save="open">${icon('send')} Publish</button>
          <button type="button" class="btn ghost" data-act="reset" hidden>Cancel edit</button>
        </div>
      </form>
      <aside class="preview">
        <div class="preview-label mono">STUDENT VIEW // live preview</div>
        <article class="manila" id="preview"></article>
      </aside>
    </div>

    <div class="section-title"><h2>Our postings</h2><span class="badge-count" id="post-count">0</span></div>
    <div id="post-list" class="cabinet"></div>`);

  const form = $('#post-form', el);
  const fill = (o) => {
    ['title', 'description', 'location', 'durationWeeks', 'availablePositions'].forEach((k) => { form[k].value = o[k] ?? ''; });
    form.applicationDeadline.value = isoDay(o.applicationDeadline);
    form.requiredSkills.value = (o.requiredSkills || []).join(', ');
    preview();
  };
  const read = () => {
    const d = formData(form);
    d.requiredSkills = (d.requiredSkills || '').split(',').map((s) => s.trim()).filter(Boolean);
    ['durationWeeks', 'availablePositions'].forEach((k) => { if (d[k] !== undefined) d[k] = Number(d[k]); });
    return d;
  };
  function preview() {
    const d = read();
    mount($('#preview', el), html`
      <div class="manila-tab mono">${company.companyName}</div>
      <div class="card-meta">${status(editing ? editing.status : 'draft')}<span class="sep"></span><span>closes ${d.applicationDeadline ? date(d.applicationDeadline) : '—'}</span></div>
      <h3>${d.title || 'Untitled internship'}</h3>
      <p>${d.description || 'The description students will read appears here.'}</p>
      <div class="tags">${d.requiredSkills.map((s) => html`<span class="tag">${s}</span>`)}</div>
      <div class="card-foot"><span>${d.durationWeeks || '?'} wks · ${d.location || '—'}</span><span class="spacer"></span><span class="mono">${d.availablePositions ?? '?'} seats</span></div>`);
  }
  form.addEventListener('input', preview);

  function startEdit(o) {
    editing = o;
    fill(o);
    $('#mode', el).textContent = `EDITING // ${o.title.toUpperCase().slice(0, 28)}`;
    $('[data-act="reset"]', el).hidden = false;
    el.closest('.content').scrollTo({ top: $('.composer', el).offsetTop - 90, behavior: 'smooth' });
  }
  function reset() {
    editing = null; fill(blank());
    $('#mode', el).textContent = 'CODE_NEW //';
    $('[data-act="reset"]', el).hidden = true;
  }

  async function load() {
    const res = await api.get('/opportunities?scope=company');
    rows = res.data;
    $('#post-count', el).textContent = res.total;
    mount($('#post-list', el), rows.length ? html`${rows.map((o, i) => {
      const c = o.applicationCounts || {};
      const apps = Object.values(c).reduce((a, b) => a + b, 0);
      return html`
      <article class="drawer s-${o.status}" style="--i:${i}">
        <div class="drawer-tab mono">CODE_${String(i + 1).padStart(3, '0')} //<b>${o.status}</b></div>
        <div class="drawer-body">
          <div>
            <h3>${o.title}</h3>
            <div class="muted" style="font-size:12.5px">${o.location} · ${o.durationWeeks} wks · deadline ${date(o.applicationDeadline)}</div>
          </div>
          <div class="drawer-stats">
            <div><b>${o.availablePositions}</b><small>seats</small></div>
            <div><b>${apps}</b><small>applicants</small></div>
            <div><b>${c.approved || 0}</b><small>approved</small></div>
          </div>
          <div class="row-actions">
            <button class="btn sm" data-edit="${o._id}">${icon('edit')} Edit</button>
            ${o.status === 'draft' ? html`<button class="btn lime sm" data-publish="${o._id}">Publish</button>` : ''}
            ${o.status !== 'closed' ? html`<button class="btn danger sm" data-close-post="${o._id}" data-draft="${o.status === 'draft'}">${o.status === 'draft' ? 'Delete' : 'Close'}</button>` : ''}
          </div>
        </div>
      </article>`;
    })}` : empty('No postings yet. Use the form above to publish your first internship.', 'briefcase'));
  }

  el.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    try {
      if (b.dataset.save) {
        setLoading(b, true);
        const body = { ...read(), status: b.dataset.save === 'open' ? 'open' : (editing && editing.status !== 'draft' ? editing.status : 'draft') };
        if (editing) await api.patch(`/opportunities/${editing._id}`, { ...body, version: editing.version }); else await api.post('/opportunities', body);
        toast(editing ? 'Posting updated.' : body.status === 'open' ? 'Posting published. Students can apply now.' : 'Draft saved.', { code: editing ? 200 : 201 });
        setLoading(b, false); reset(); await load();
      }
      if (b.dataset.act === 'reset') reset();
      if (b.dataset.edit) startEdit(rows.find((o) => o._id === b.dataset.edit));
      if (b.dataset.publish) { setLoading(b, true); await api.patch(`/opportunities/${b.dataset.publish}`, { status: 'open', version: rows.find((o) => o._id === b.dataset.publish).version }); toast('Posting published.', { code: 200 }); await load(); }
      if (b.dataset.closePost) {
        const draft = b.dataset.draft === 'true';
        const ok = await openModal({
          title: draft ? 'Delete draft?' : 'Close posting?',
          body: html`<div class="callout">${icon('info')}<div>${draft ? 'The draft was never published, so it is removed permanently.'
            : 'Students can no longer apply. The record is kept (status closed) so existing applications stay valid.'}</div></div>`,
          foot: html`<button class="btn" data-close>Cancel</button><button class="btn danger" data-ok>${draft ? 'Delete' : 'Close posting'}</button>`,
          onMount: (o, close) => $('[data-ok]', o).addEventListener('click', () => close(true))
        });
        if (ok) { await api.del(`/opportunities/${b.dataset.closePost}`); toast(draft ? 'Draft deleted.' : 'Posting closed.', { code: 200 }); await load(); }
      }
    } catch (err) { setLoading(b, false); showFieldErrors(form, err); toastError(err); if (err.status === 409) { reset(); await load(); } }
  });

  reset();
  await load();
}
