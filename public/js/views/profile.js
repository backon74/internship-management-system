import { api } from '../api.js';
import { html, mount, $, icon, avatar, formData, showFieldErrors, toast, toastError, setLoading, isoDay } from '../ui.js';

export async function render({ el }) {
  const p = await api.get('/students/me');
  mount(el, html`
    <section class="hero">
      ${avatar(p.fullName, 'student')}
      <div><div class="muted mono" style="font-size:11px">students / ${p._id}</div><h1>${p.fullName}</h1>
        <div class="muted" style="margin-top:4px">${p.email}</div></div>
      <div class="facts">
        <div class="fact"><small>Student number</small><b class="mono">${p.studentNumber}</b></div>
        <div class="fact"><small>Year</small><b>${p.academicYear}</b></div>
        <div class="fact"><small>Skills</small><b>${(p.skills || []).length}</b></div>
      </div>
    </section>
    <div class="two-col">
      <div class="panel">
        <h3>Edit profile</h3>
        <form id="profile-form" novalidate>
          <div class="grid-2">
            <div class="field"><label>Major</label><input name="major" value="${p.major || ''}"></div>
            <div class="field"><label>Academic year</label><select name="academicYear">
              ${['Year 1', 'Year 2', 'Year 3', 'Year 4'].map((y) => html`<option ${p.academicYear === y ? 'selected' : ''}>${y}</option>`)}</select></div>
          </div>
          <div class="field"><label>Phone</label><input name="phone" value="${p.phone || ''}" placeholder="+973 3000 0000"></div>
          <div class="field"><label>Skills <span class="mono">embedded array</span></label><input name="skills" value="${(p.skills || []).join(', ')}"></div>
          <div class="grid-2">
            <div class="field"><label>Available from</label><input type="date" name="startDate" value="${isoDay(p.availability && p.availability.startDate)}"></div>
            <div class="field"><label>Available until</label><input type="date" name="endDate" value="${isoDay(p.availability && p.availability.endDate)}"></div>
          </div>
          <button class="btn dark" type="submit">${icon('check')} Save changes</button>
        </form>
      </div>
      <div class="panel">
        <h3>How this is stored</h3>
        <div class="callout">${icon('database')}<div>The profile is one document in <code>students</code>. <code>skills</code> and <code>availability</code>
          are <b>embedded</b> because they are small and always read with the profile. The account itself lives in <code>users</code> and is
          <b>referenced</b> by <code>userId</code>, joined here with <code>$lookup</code>.</div></div>
        <div class="callout">${icon('lock')}<div><code>studentNumber</code> and <code>userId</code> are not in the update allow-list, so they cannot be changed from this form even if a request tries to.</div></div>
        <dl class="kv">
          <dt>userId</dt><dd class="mono">${p.userId}</dd>
          <dt>studentNumber</dt><dd class="mono">${p.studentNumber} <span class="muted">(unique index)</span></dd>
        </dl>
      </div>
    </div>`);

  const form = $('#profile-form', el);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button');
    const d = formData(form);
    const body = { major: d.major, academicYear: d.academicYear, phone: d.phone,
      skills: (d.skills || '').split(',').map((s) => s.trim()).filter(Boolean) };
    if (d.startDate || d.endDate) body.availability = { startDate: d.startDate, endDate: d.endDate };
    setLoading(btn, true);
    try { await api.patch('/students/me', body); toast('Profile updated.', { code: 200 }); } catch (err) { showFieldErrors(form, err); toastError(err); }
    setLoading(btn, false);
  });
}
