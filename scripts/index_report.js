// Shows how MongoDB runs each important query of the API, using explain("executionStats"):  npm run test:indexes
// A query passes if it uses an index (IXSCAN) rather than reading the whole collection (COLLSCAN).
const { MongoClient, ObjectId } = require('mongodb');
const { DB_NAME, need } = require('./lib/env');

const oid = (n) => new ObjectId(n.toString(16).padStart(24, '0'));
const QUERIES = [
  ['Login by email', 'users', { email: 'maryam.alsayed@example.edu' }],
  ['Supervisor list by role', 'users', { role: 'company_supervisor', isActive: true }, { fullName: 1 }],
  ['Profile of the logged-in user', 'students', { userId: oid(1000) }],
  ['Company list by name', 'companies', {}, { companyName: 1 }],
  ['Open opportunities by deadline', 'internship_opportunities', { status: 'open', applicationDeadline: { $gte: new Date() } }, { applicationDeadline: 1 }],
  ['Search open opportunities', 'internship_opportunities', { status: 'open', applicationDeadline: { $gte: new Date() }, title: { $regex: 'cloud', $options: 'i' } }, { applicationDeadline: 1 }],
  ['Postings of one company', 'internship_opportunities', { companyId: oid(3000) }, { createdAt: -1 }],
  ["A student's applications", 'applications', { studentId: oid(2000) }, { applicationDate: -1 }],
  ['Review queue (pending)', 'applications', { status: 'pending' }, { applicationDate: -1 }],
  ['Applicants of one opportunity', 'applications', { opportunityId: oid(4010) }],
  ["A student's placements", 'placements', { studentId: oid(2000) }, { startDate: 1 }],
  ["A company supervisor's interns", 'placements', { supervisorId: oid(1120) }, { startDate: 1 }],
  ["An academic supervisor's students", 'placements', { academicSupervisorId: oid(1110) }, { startDate: 1 }],
  ['Placements by status', 'placements', { status: 'active' }, { startDate: 1 }],
  ['Reports of one placement', 'progress_reports', { placementId: oid(6012) }, { submittedAt: 1 }],
  ['Evaluation of one placement', 'evaluations', { placementId: oid(6000) }],
  ['Newest audit events', 'audit_logs', {}, { timestamp: -1 }, 20],
  ['Audit events of one type', 'audit_logs', { action: 'LOGIN_FAILED' }, { timestamp: -1 }, 20],
  ['Audit history of one user', 'audit_logs', { userId: oid(1000) }, { timestamp: -1 }, 20]
];

function stages(plan, out = []) {
  if (!plan) return out;
  out.push(plan);
  stages(plan.inputStage, out);
  (plan.inputStages || []).forEach((s) => stages(s, out));
  return out;
}

async function explain(db, [, collection, filter, sort, limit]) {
  let cursor = db.collection(collection).find(filter);
  if (sort) cursor = cursor.sort(sort);
  if (limit) cursor = cursor.limit(limit);
  const e = await cursor.explain('executionStats');
  const all = stages(e.executionStats.executionStages);
  const index = all.find((s) => s.indexName);
  return {
    index: index ? index.indexName : null,
    plan: index ? 'IXSCAN' : 'COLLSCAN',
    sort: !sort ? '-' : all.some((s) => s.stage === 'SORT') ? 'memory' : 'index',
    keys: e.executionStats.totalKeysExamined, docs: e.executionStats.totalDocsExamined, returned: e.executionStats.nReturned, ms: e.executionStats.executionTimeMillis
  };
}
module.exports = { QUERIES, explain };

if (require.main === module) {
  (async () => {
    const client = new MongoClient(need('ADMIN_URI'), { serverSelectionTimeoutMS: 8000 });
    let bad = 0;
    try {
      await client.connect();
      console.log(`${'Query'.padEnd(34)} ${'Plan'.padEnd(9)} ${'Index used'.padEnd(36)} ${'Sort by'.padEnd(7)} ${'Docs read'.padStart(9)} ${'Returned'.padStart(8)}`);
      console.log('-'.repeat(108));
      for (const q of QUERIES) {
        const r = await explain(client.db(DB_NAME), q);
        if (r.plan === 'COLLSCAN') bad++;
        console.log(`${q[0].padEnd(34)} ${r.plan.padEnd(9)} ${(r.index || '(whole collection)').padEnd(36)} ${r.sort.padEnd(7)} ${String(r.docs).padStart(9)} ${String(r.returned).padStart(8)}`);
      }
    } finally { await client.close(); }
    console.log(`\n${QUERIES.length - bad} of ${QUERIES.length} queries use an index.`);
    if (bad) process.exit(1);
  })().catch((err) => { console.error(err.message); process.exit(1); });
}
