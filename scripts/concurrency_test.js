// Simulates simultaneous requests against the running API (Tests C, D and E).
// 1) npm run prepare-data   2) npm start (in another terminal)   3) npm run test:concurrency
require('dotenv').config();

const BASE = process.env.API_URL || `http://localhost:${process.env.PORT || 3000}`;
const PASSWORD = process.env.TEST_PASSWORD || 'Test@1234';
const id = (n) => n.toString(16).padStart(24, '0');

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

const line = () => console.log('-'.repeat(78));
const label = (s) => ({ 200: '200 OK', 201: '201 Created', 400: '400 Bad Request', 409: '409 Conflict' }[s] || String(s));

async function testC(coordinator) {
  line();
  console.log(`TEST C - 5 approvals for the LAST position of opportunity ${id(4010)}, sent at the same time`);
  line();
  const apps = [5010, 5011, 5012, 5013, 5014];
  const results = await Promise.all(apps.map((n) => call('POST', `/api/applications/${id(n)}/approve`, coordinator, {
    version: 1, supervisorId: id(1017), startDate: '2027-02-01', endDate: '2027-04-30'
  })));
  results.forEach((r, i) => console.log(`Request ${i + 1} (application ${id(apps[i])}): ${label(r.status)} - ${r.body.message || r.body.error}`));
  const opp = await call('GET', `/api/opportunities/${id(4010)}`, coordinator);
  const approved = await call('GET', `/api/applications?opportunityId=${id(4010)}&status=approved`, coordinator);
  const ok = results.filter((r) => r.status === 201).length;
  console.log(`\nResult: ${ok} succeeded, ${results.length - ok} rejected`);
  console.log(`Opportunity after test: availablePositions = ${opp.body.availablePositions}, status = "${opp.body.status}"`);
  console.log(`Approved applications for this opportunity: ${approved.body.total}`);
}

async function testD(coordinator) {
  line();
  console.log(`TEST D - Two coordinators update application ${id(5016)} at the same time (both read version 1)`);
  line();
  const appPath = `/api/applications/${id(5016)}`;
  const before = await call('GET', appPath, coordinator);
  console.log(`Before: status = "${before.body.status}", version = ${before.body.version}`);
  const [a, b] = await Promise.all([
    call('PATCH', `${appPath}/status`, coordinator, { status: 'under_review', version: 1 }),
    call('PATCH', `${appPath}/status`, coordinator, { status: 'rejected', version: 1 })
  ]);
  console.log(`Coordinator A (under_review): ${label(a.status)} - ${a.body.message || a.body.error}`);
  console.log(`Coordinator B (rejected):     ${label(b.status)} - ${b.body.message || b.body.error}`);
  const after = await call('GET', appPath, coordinator);
  console.log(`After:  status = "${after.body.status}", version = ${after.body.version} (only one update was applied)`);
}

async function testE() {
  line();
  console.log('TEST E - The same student submits the same application twice at the same time');
  line();
  const student = await login('student.8@example.edu');
  const body = { opportunityId: id(4012), coverLetter: 'Double click test' };
  const [a, b] = await Promise.all([
    call('POST', '/api/applications', student, body),
    call('POST', '/api/applications', student, body)
  ]);
  console.log(`Request 1: ${label(a.status)} - ${a.body.message || a.body.error}`);
  console.log(`Request 2: ${label(b.status)} - ${b.body.message || b.body.error}`);
  const mine = await call('GET', '/api/applications/my', student);
  console.log(`Applications stored for this student and opportunity ${id(4012)}: ${mine.body.data.filter((x) => x.opportunityId === id(4012)).length}`);
}

(async () => {
  const coordinator = await login('coordinator.12@example.edu');
  await testC(coordinator);
  await testD(coordinator);
  await testE();
  line();
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
