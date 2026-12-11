// Measures the effect of the indexes on a large data set:  npm run benchmark
// Builds a separate, temporary database (internship_benchmark) with 100,000 applications and 100,000 audit logs,
// runs each query without and with the project's indexes, prints both and deletes the temporary database.
const { MongoClient, ObjectId } = require('mongodb');
const { need, assertLocal } = require('./lib/env');
const indexes = require('../database/indexes');
const { explain } = require('./index_report');

const SIZE = Number(process.argv[2] || 100000);
const RUNS = 15;
const TEMP = 'internship_benchmark';

// A small seeded random generator, so every run builds the same data.
let seed = 412;
const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = (list) => list[Math.floor(random() * list.length)];
const ids = (n) => Array.from({ length: n }, () => new ObjectId());

async function fill(db) {
  const people = ids(SIZE / 20); const opportunities = ids(Math.max(20, SIZE / 200)); const supervisors = ids(Math.max(10, SIZE / 1000));
  const start = Date.now() - 365 * 864e5;
  const when = () => new Date(start + random() * 365 * 864e5);
  const status = () => { const x = random(); return x < 0.02 ? 'pending' : x < 0.04 ? 'under_review' : x < 0.2 ? 'approved' : x < 0.9 ? 'rejected' : 'withdrawn'; };
  const insert = async (name, n, make) => {
    for (let i = 0; i < n; i += 5000) {
      await db.collection(name).insertMany(Array.from({ length: Math.min(5000, n - i) }, (_, k) => make(i + k)), { ordered: false, writeConcern: { w: 1 } });
    }
  };
  // Student i applies to a different opportunity each time, so the unique index on both fields stays valid.
  await insert('applications', SIZE, (i) => ({ studentId: people[i % people.length], opportunityId: opportunities[(Math.floor(i / people.length) * 7 + i) % opportunities.length],
    applicationDate: when(), status: status(), coverLetter: 'x'.repeat(200), documents: [], version: 1 }));
  const ACTIONS = ['LOGIN_SUCCESS', 'LOGIN_SUCCESS', 'LOGIN_SUCCESS', 'LOGIN_SUCCESS', 'APPLICATION_SUBMIT', 'REPORT_SUBMIT', 'ACCESS_DENIED', 'APPLICATION_APPROVE'];
  await insert('audit_logs', SIZE, (i) => ({ userId: pick(people), action: i % 500 === 0 ? 'LOGIN_FAILED' : pick(ACTIONS), entityType: 'user', entityId: null, timestamp: when(), result: 'success', details: {} }));
  await insert('placements', SIZE / 5, () => ({ applicationId: new ObjectId(), studentId: new ObjectId(), companyId: new ObjectId(), supervisorId: pick(supervisors), academicSupervisorId: pick(supervisors),
    startDate: when(), endDate: new Date(), status: 'completed' }));
  return { person: people[0], opportunity: opportunities[0], supervisor: supervisors[0] };
}

(async () => {
  const uri = need('ADMIN_URI');
  assertLocal(uri);
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
  await client.connect();
  const db = client.db(TEMP);
  try {
    await db.dropDatabase();
    console.log(`Building ${SIZE.toLocaleString('en')} applications, ${SIZE.toLocaleString('en')} audit logs and ${(SIZE / 5).toLocaleString('en')} placements ...`);
    const x = await fill(db);
    const queries = [
      ["A student's applications", 'applications', { studentId: x.person }, { applicationDate: -1 }],
      ['Review queue (pending)', 'applications', { status: 'pending' }, { applicationDate: -1 }, 50],
      ['Applicants of one opportunity', 'applications', { opportunityId: x.opportunity }],
      ["A supervisor's interns", 'placements', { supervisorId: x.supervisor }, { startDate: 1 }],
      ['Newest audit events', 'audit_logs', {}, { timestamp: -1 }, 20],
      ['Audit events of one type', 'audit_logs', { action: 'LOGIN_FAILED' }, { timestamp: -1 }, 20],
      ['Audit history of one user', 'audit_logs', { userId: x.person }, { timestamp: -1 }, 20]
    ];
    const measure = async () => {
      const out = [];
      for (const q of queries) {
        const [, c, filter, sort, limit] = q;
        const run = () => { let cur = db.collection(c).find(filter); if (sort) cur = cur.sort(sort); if (limit) cur = cur.limit(limit); return cur.toArray(); };
        for (let i = 0; i < 3; i++) await run(); // warm up, so both measurements read from memory
        const times = [];
        for (let i = 0; i < RUNS; i++) { const t = performance.now(); await run(); times.push(performance.now() - t); }
        times.sort((a, b) => a - b);
        out.push({ ms: times[Math.floor(RUNS / 2)], ...(await explain(db, q)), median: times[Math.floor(RUNS / 2)] });
      }
      return out;
    };
    const writeTest = async () => {
      const docs = () => Array.from({ length: 1000 }, () => ({ userId: new ObjectId(), action: 'WRITE_TEST', entityType: 'x', entityId: null, timestamp: new Date(), result: 'success' }));
      const times = [];
      for (let i = 0; i < 7; i++) { const d = docs(); const t = performance.now(); await db.collection('audit_logs').insertMany(d, { writeConcern: { w: 1 } }); times.push(performance.now() - t); await db.collection('audit_logs').deleteMany({ action: 'WRITE_TEST' }); }
      return times.sort((a, b) => a - b)[3];
    };

    const before = await measure();
    const writeBefore = await writeTest();
    const t0 = Date.now();
    for (const { c, key, q, ...options } of indexes.filter((i) => ['applications', 'audit_logs', 'placements'].includes(i.c))) await db.collection(c).createIndex(key, options);
    console.log(`Indexes built in ${((Date.now() - t0) / 1000).toFixed(1)} seconds.\n`);
    const after = await measure();
    const writeAfter = await writeTest();

    console.log(`${''.padEnd(31)} ${'WITHOUT INDEXES'.padStart(22)}   ${'WITH INDEXES'.padStart(20)}`);
    console.log(`${'Query'.padEnd(31)} ${'Docs read'.padStart(11)} ${'Time'.padStart(10)}   ${'Docs read'.padStart(9)} ${'Time'.padStart(10)}   ${'Faster'.padStart(7)}`);
    console.log('-'.repeat(86));
    queries.forEach((q, i) => {
      const a = before[i]; const b = after[i];
      console.log(`${q[0].padEnd(31)} ${a.docs.toLocaleString('en').padStart(11)} ${`${a.median.toFixed(1)} ms`.padStart(10)}   ${b.docs.toLocaleString('en').padStart(9)} ${`${b.median.toFixed(1)} ms`.padStart(10)}   ${`${Math.round(a.median / b.median)}x`.padStart(7)}`);
    });
    console.log(`\nThe cost: inserting 1,000 audit logs takes ${writeBefore.toFixed(0)} ms without indexes and ${writeAfter.toFixed(0)} ms with them.`);
    console.log(`Times are the median of ${RUNS} runs.`);
  } finally {
    await db.dropDatabase();
    await client.close();
  }
})().catch((err) => { console.error(err.message); process.exit(1); });
