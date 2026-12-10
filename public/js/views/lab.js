// Concurrency Lab: fires real simultaneous requests at the API to demonstrate
// (1) the approve transaction + conditional update under contention and (2) optimistic locking.
// A third panel follows the replica set live, for the failover demonstration.
import { api, request, session } from '../api.js';
import { html, mount, $, icon, status, toast, toastError, setLoading } from '../ui.js';

export async function render({ el }) {
  const [opps, sups, academics, queue] = await Promise.all([
    api.get('/opportunities?status=open&limit=50'),
    api.get('/users/supervisors?role=company_supervisor'),
    api.get('/users/supervisors?role=academic_supervisor'),
    api.get('/applications?status=pending&limit=100')
  ]);
  // Start with the opportunity that has the most applicants competing for its seats.
  const pressure = (o) => queue.data.filter((a) => a.opportunityId === o._id).length / Math.max(1, o.availablePositions);
  opps.data.sort((a, b) => pressure(b) - pressure(a));

  mount(el, html`
    <div class="page-head">
      <div><h1>Concurrency Lab</h1>
        <p>Sends real, simultaneous requests with <span class="mono">Promise.all</span> and shows how MongoDB keeps the data consistent.
          Run <span class="mono">npm run prepare-data</span> first for the ready-made test records.</p></div>
    </div>
    <div class="lab-grid">
      <section class="lab">
        <h3>${icon('zap')} Race for the last seat</h3>
        <p>Approves every pending application of one opportunity <b>at the same time</b>. Each approval is a transaction whose step 2 only
          matches when <span class="mono">availablePositions &gt; 0</span>. Losers get <span class="mono">409</span> and their step 1 is rolled back.</p>
        <div class="field"><label>Opportunity</label><select id="race-opp">
          ${opps.data.map((o) => html`<option value="${o._id}">${o.title} · ${o.availablePositions} seat(s)</option>`)}</select></div>
        <div class="seat-meter" id="seats"></div>
        <div class="lanes" id="race-lanes"></div>
        <button class="btn dark" id="race-go">${icon('zap')} Fire simultaneous approvals</button>
        <div id="race-result"></div>
      </section>

      <section class="lab">
        <h3>${icon('lock')} Two coordinators, one record</h3>
        <p>Two reviewers loaded the same application at <span class="mono">version N</span> and both press a button at the same moment.
          The update filter includes the version, so exactly one write matches; the other gets <span class="mono">409 changed by another user</span>.</p>
        <div class="field"><label>Pending application</label><select id="lock-app"></select></div>
        <div class="lanes" id="lock-lanes"></div>
        <button class="btn dark" id="lock-go">${icon('users')} Send both updates at once</button>
        <div id="lock-result"></div>
      </section>
      <section class="lab lab-wide">
        <h3>${icon('database')} Replica set, live</h3>
        <p>Three copies of the database. Run <span class="mono">npm run demo:failover</span> in a Terminal to crash the primary:
          the other two elect a new one within seconds and this page keeps working.</p>
        <div class="members" id="members"></div>
        <div class="muted mono" style="font-size:11px" id="cluster-note">Checking…</div>
      </section>
    </div>
    <div class="callout" style="margin-top:18px">${icon('terminal')}<div>Every request also appears in the dark dock below. Click one to see the exact JSON MongoDB returned through the API.</div></div>`);

  const raceSel = $('#race-opp', el);
  const lockSel = $('#lock-app', el);

  async function seats() {
    const o = await api.get(`/opportunities/${raceSel.value}`);
    mount($('#seats', el), html`${Array.from({ length: Math.max(o.availablePositions, 1) + 0 }, (_, i) => html`<span class="seat ${i < o.availablePositions ? 'free' : ''}"></span>`)}
      <span class="muted mono" style="font-size:11px;align-self:center;margin-left:6px">${o.availablePositions} free · ${o.status}</span>`);
    return o;
  }
  async function raceApps(draw = true) {
    const res = await api.get(`/applications?opportunityId=${raceSel.value}&limit=20`);
    const pending = res.data.filter((a) => ['pending', 'under_review'].includes(a.status));
    if (!draw) return pending; // keep the finished race visible
    mount($('#race-lanes', el), pending.length ? html`${pending.map((a) => html`
      <div class="lane" data-lane="${a._id}"><span class="who">${a.student ? a.student.studentNumber : a._id.slice(-6)}</span>
        <div class="lane-track"><div class="lane-run"></div></div><span class="res">ready · v${a.version}</span></div>`)}`
      : html`<div class="muted" style="font-size:12.5px">No pending applications for this opportunity.</div>`);
    return pending;
  }
  async function lockApps(draw = true) {
    const res = await api.get('/applications?status=pending&limit=50');
    mount(lockSel, html`${res.data.map((a) => html`<option value="${a._id}" data-v="${a.version}">${a.student ? a.student.fullName : ''} · ${a.opportunity ? a.opportunity.title : ''} (v${a.version})</option>`)}`);
    if (!draw) return;
    mount($('#lock-lanes', el), html`${['Coordinator A', 'Coordinator B'].map((w) => html`
      <div class="lane" data-who="${w}"><span class="who">${w}</span><div class="lane-track"><div class="lane-run"></div></div><span class="res">ready</span></div>`)}`);
  }

  // Follows the replica set every second, until the user leaves this page.
  const token = session.get().token;
  let lastPrimary = null;
  (async function follow() {
    while (el.isConnected) {
      const slow = setTimeout(() => { $('#cluster-note', el).textContent = 'Election in progress: waiting for a new primary…'; }, 900);
      const t0 = performance.now();
      try {
        const res = await fetch('/api/stats/cluster', { headers: { Authorization: `Bearer ${token}` } }); // not shown in the request dock
        if (res.status === 401) { clearTimeout(slow); return; }
        if (!res.ok) throw new Error();
        const c = await res.json();
        mount($('#members', el), html`${c.members.map((m) => html`<div class="member m-${m.state.toLowerCase()}"><b>${m.state}</b><span class="mono">${m.host}</span></div>`)}`);
        const changed = lastPrimary && c.primary && c.primary !== lastPrimary;
        if (changed) toast(`Failover complete. New primary: ${c.primary}`, { code: 'DB' });
        if (c.primary) lastPrimary = c.primary;
        $('#cluster-note', el).textContent = `Replica set ${c.name} · primary ${c.primary || 'being elected…'} · answered in ${Math.round(performance.now() - t0)} ms`;
      } catch { $('#cluster-note', el).textContent = 'No primary yet, trying again…'; }
      clearTimeout(slow);
      await new Promise((r) => setTimeout(r, 1000));
    }
  })();

  let pending = [];
  raceSel.addEventListener('change', async () => { $('#race-result', el).innerHTML = ''; await seats(); pending = await raceApps(); });
  await seats(); pending = await raceApps(); await lockApps();

  $('#race-go', el).addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    if (!pending.length || !academics.data.length) return;
    setLoading(btn, true);
    pending.forEach((a) => { const l = el.querySelector(`[data-lane="${a._id}"]`); l.className = 'lane go'; $('.res', l).textContent = 'in flight…'; });
    const companyId = opps.data.find((o) => o._id === raceSel.value).companyId;
    const supervisor = sups.data.find((s) => s.companyId === companyId);
    if (!supervisor) { setLoading(btn, false); toast('This company has no supervisor account yet.', { kind: 'err' }); return; }
    const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
    const body = (a) => ({ version: a.version, supervisorId: supervisor._id, academicSupervisorId: academics.data[0]._id, startDate: day(30), endDate: day(114) });
    // All requests leave the browser in the same tick.
    const results = await Promise.all(pending.map((a) => request('POST', `/applications/${a._id}/approve`, body(a))));
    await new Promise((r) => setTimeout(r, 650)); // let the lanes finish animating
    results.forEach((r, i) => {
      const l = el.querySelector(`[data-lane="${pending[i]._id}"]`);
      l.className = `lane ${r.status === 201 ? 'win' : 'lose'}`;
      $('.res', l).textContent = `${r.status} · ${r.ms}ms`;
    });
    const won = results.filter((r) => r.status === 201).length;
    const o = await seats();
    const check = await api.get(`/applications?opportunityId=${raceSel.value}&limit=20`);
    const stillPending = check.data.filter((a) => a.status === 'pending').length;
    mount($('#race-result', el), html`<div class="lab-result">
      <b>${won}</b> committed, <b>${results.length - won}</b> rejected with 409. Seats now <code>${o.availablePositions}</code>, status ${status(o.status)}.
      <br><span class="muted">${stillPending} losing application(s) are still <code>pending</code>: their step-1 update was rolled back with the aborted transaction.</span></div>`);
    setLoading(btn, false);
    pending = await raceApps(false);
    await lockApps(false);
  });

  $('#lock-go', el).addEventListener('click', async (e) => {
    const opt = lockSel.selectedOptions[0];
    if (!opt) return;
    const btn = e.currentTarget;
    setLoading(btn, true);
    const lanes = [...el.querySelectorAll('#lock-lanes .lane')];
    lanes.forEach((l) => { l.className = 'lane go'; $('.res', l).textContent = 'in flight…'; });
    const version = Number(opt.dataset.v);
    try {
      const [a, b] = await Promise.all([
        request('PATCH', `/applications/${opt.value}/status`, { status: 'under_review', version }),
        request('PATCH', `/applications/${opt.value}/status`, { status: 'rejected', version })
      ]);
      await new Promise((r) => setTimeout(r, 650));
      [a, b].forEach((r, i) => { lanes[i].className = `lane ${r.status === 200 ? 'win' : 'lose'}`; $('.res', lanes[i]).textContent = `${r.status} · ${i ? 'reject' : 'review'}`; });
      const winner = [a, b].find((r) => r.status === 200);
      const loser = [a, b].find((r) => r.status !== 200);
      mount($('#lock-result', el), html`<div class="lab-result">
        Both sent <code>version: ${version}</code>. Winner set status to ${status(winner ? winner.data.application.status : 'pending')}
        and bumped the version to <code>${winner ? winner.data.application.version : '?'}</code>.
        <br><span class="muted">Loser: ${loser ? `${loser.status} · ${loser.data.error}` : 'none'}</span></div>`);
    } catch (err) { toastError(err); }
    setLoading(btn, false);
    await lockApps(false);
  });
}

