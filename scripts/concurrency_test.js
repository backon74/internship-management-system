// Sends simultaneous requests to the running API and checks that the data stays correct.
//   npm run prepare-data  ->  npm start (in another Terminal)  ->  npm run test:concurrency
require('./lib/env');

const BASE = process.env.API_URL || `http://localhost:${process.env.PORT || 3000}`;
const PASSWORD = process.env.TEST_PASSWORD || 'Test@1234';
const id = (n) => n.toString(16).padStart(24, '0');
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const dates = { startDate: day(30), endDate: day(114) };
const ACADEMIC = id(1110);

async function call(method, path, token, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: res.status, body: await res.json() };
}
async function login(email) {
  const r = await call('POST', '/api/auth/login', null, { email, password: PASSWORD });
  if (r.status !== 200) throw new Error(`Login failed for ${email}: ${JSON.stringify(r.body)}`);
  return r.body.token;
}

let failures = 0;
const title = (text) => console.log(`\n${'-'.repeat(86)}\n${text}\n${'-'.repeat(86)}`);
const show = (who, r) => console.log(`  ${who.padEnd(28)} ${r.status}  ${r.body.message || r.body.error}`);
const count = (rs, s) => rs.filter((r) => r.status === s).length;
function check(label, ok) { if (!ok) failures++; console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}`); }
const approve = (token, app, supervisorId) => call('POST', `/api/applications/${id(app)}/approve`, token, { version: 1, supervisorId, academicSupervisorId: ACADEMIC, ...dates });

(async () => {
  const [coordinator, student, supervisor] = await Promise.all(['mona.alrashed@example.edu', 'yusuf.aldoseri@example.edu', 'sofia.petrova@example.edu'].map(login));

  title('TEST C - Five approvals for the last seat, at the same time      (transaction + conditional update)');
  const apps = [5040, 5041, 5042, 5043, 5044];
  const c = await Promise.all(apps.map((n) => approve(coordinator, n, id(1127))));
  c.forEach((r, i) => show(`Application ${i + 1}`, r));
  const seat = (await call('GET', `/api/opportunities/${id(4010)}`, coordinator)).body;
  const after = (await call('GET', `/api/applications?opportunityId=${id(4010)}`, coordinator)).body.data;
  check('Exactly one approval succeeded', count(c, 201) === 1 && count(c, 409) === 4);
  check(`No seat was oversold (seats left: ${seat.availablePositions}, status: ${seat.status})`, seat.availablePositions === 0 && seat.status === 'filled');
  check('The four losing applications were rolled back to pending, version 1', after.filter((a) => a.status === 'pending' && a.version === 1).length === 4);

  title('TEST D - Two coordinators review the same application            (optimistic locking)');
  const d = await Promise.all(['under_review', 'rejected'].map((status) => call('PATCH', `/api/applications/${id(5046)}/status`, coordinator, { status, version: 1 })));
  show('Coordinator A (review)', d[0]); show('Coordinator B (reject)', d[1]);
  check('One update was saved and the other was told about the conflict', count(d, 200) === 1 && count(d, 409) === 1);

  title('TEST E - A student double-clicks "Submit application"             (unique index)');
  const e = await Promise.all([1, 2].map(() => call('POST', '/api/applications', student, { opportunityId: id(4016), coverLetter: 'Double click' })));
  e.forEach((r, i) => show(`Click ${i + 1}`, r));
  check('Only one application was stored', count(e, 201) === 1 && count(e, 409) === 1);

  title('TEST F - Twenty evaluations for one placement, at the same time  (unique index)');
  const body = { placementId: id(6014), technicalSkillsScore: 80, communicationScore: 80, professionalismScore: 80, overallComments: 'Concurrency test' };
  const f = await Promise.all(Array.from({ length: 20 }, () => call('POST', '/api/evaluations', supervisor, body)));
  console.log(`  201 Created: ${count(f, 201)}    409 Conflict: ${count(f, 409)}    (before the fix, up to 9 of 20 were stored)`);
  check('Only one evaluation was stored', count(f, 201) === 1 && count(f, 409) === 19);

  title('TEST G - One student approved for two internships at once        (transaction + partial unique index)');
  const g = await Promise.all([approve(coordinator, 5048, id(1120)), approve(coordinator, 5049, id(1122))]);
  show('Frontend Developer', g[0]); show('IT Support', g[1]);
  const seats = await Promise.all([4014, 4016].map((n) => call('GET', `/api/opportunities/${id(n)}`, coordinator)));
  check('Only one placement was created', count(g, 201) === 1 && count(g, 409) === 1);
  check('The losing internship got its seat back', seats[0].body.availablePositions + seats[1].body.availablePositions === 5);

  title('TEST H - A form opened before an approval is saved after it      (lost update)');
  const before = (await call('GET', `/api/opportunities/${id(4012)}`, coordinator)).body;
  const approved = await approve(coordinator, 5047, id(1128));
  const stale = await call('PATCH', `/api/opportunities/${id(4012)}`, coordinator, { version: before.version, title: before.title, availablePositions: before.availablePositions });
  show('Approval takes a seat', approved); show('Old form is saved', stale);
  const now = (await call('GET', `/api/opportunities/${id(4012)}`, coordinator)).body;
  check(`The old form did not give the seat back (${before.availablePositions} -> ${now.availablePositions})`, approved.status === 201 && stale.status === 409 && now.availablePositions === before.availablePositions - 1);

  title('TEST I - Six wrong passwords for one account                     (rate limit)');
  const target = 'reem.aljalahma@example.edu';
  const i = [];
  for (let n = 0; n < 6; n++) i.push(await call('POST', '/api/auth/login', null, { email: target, password: 'WrongPassword1' }));
  console.log(`  Answers: ${i.map((r) => r.status).join(', ')}`);
  check('The sixth attempt is blocked', i[5].status === 429);
  const other = await call('POST', '/api/auth/login', null, { email: 'salman.alqassab@example.edu', password: PASSWORD });
  check('Another account on the same computer can still log in', other.status === 200);

  console.log(`\n${failures ? `${failures} check(s) FAILED` : 'All concurrency checks passed.'}`);
  if (failures) process.exit(1);
})().catch((err) => {
  console.error(err.cause && err.cause.code === 'ECONNREFUSED' ? 'The API is not running. Start it with "npm start" in another Terminal.' : err.message);
  process.exit(1);
});
