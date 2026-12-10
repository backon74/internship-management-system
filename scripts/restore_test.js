// Proves that a backup can really be restored:  npm run test:restore
// Takes a backup, simulates two disasters, restores, and compares checksums of every collection (MongoDB's dbHash).
const { spawnSync } = require('child_process');
const fs = require('fs');
const { MongoClient } = require('mongodb');
const { ROOT, DB_NAME, need, assertLocal } = require('./lib/env');

const sh = (script, ...args) => {
  const r = spawnSync('bash', [`scripts/${script}`, ...args], { cwd: ROOT, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${script} failed (exit code ${r.status}):\n${r.stdout}${r.stderr}`);
  return r.stdout.trim().split('\n').map((l) => `    ${l}`).join('\n');
};

(async () => {
  assertLocal(need('ADMIN_URI'));
  const client = new MongoClient(need('ADMIN_URI'), { serverSelectionTimeoutMS: 8000 });
  await client.connect();
  const db = client.db(DB_NAME);
  let failed = 0;
  const check = (label, ok) => { if (!ok) failed++; console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}`); };
  const snapshot = async () => {
    const { collections } = await db.command({ dbHash: 1 });
    const info = await db.listCollections().toArray();
    const shape = {};
    for (const { name, options } of info) shape[name] = { indexes: (await db.collection(name).indexes()).length, validator: Boolean(options.validator) };
    return { hash: collections, shape };
  };
  const same = (a, b) => Object.keys(a.hash).length === Object.keys(b.hash).length && Object.keys(a.hash).every((k) => a.hash[k] === b.hash[k]);
  const sameShape = (a, b) => Object.keys(a.shape).every((k) => b.shape[k] && a.shape[k].indexes === b.shape[k].indexes && a.shape[k].validator === b.shape[k].validator);
  let archive;
  try {
    console.log('1. Back up');
    const before = await snapshot();
    console.log(sh('backup.sh'));
    archive = fs.readdirSync(`${ROOT}/backups/daily`).filter((f) => f.endsWith('.archive.gz')).sort().pop();
    archive = `backups/daily/${archive}`;

    console.log('\n2. Accident: every application is deleted, then only that collection is restored');
    console.log(`    Applications before: ${await db.collection('applications').countDocuments()}`);
    await db.collection('applications').deleteMany({});
    console.log(`    After the accident:  ${await db.collection('applications').countDocuments()}`);
    console.log(sh('restore.sh', archive, 'applications'));
    console.log(`    After the restore:   ${await db.collection('applications').countDocuments()}`);
    check('Every collection is identical to before (checksums match)', same(before, await snapshot()));

    console.log('\n3. Disaster: the whole database is dropped, then everything is restored');
    await db.dropDatabase();
    console.log(`    Collections left: ${(await db.listCollections().toArray()).length}`);
    console.log(sh('restore.sh', archive));
    const after = await snapshot();
    check('Every collection is identical to before (checksums match)', same(before, after));
    check('All indexes and validators are back', sameShape(before, after));
  } catch (err) {
    if (archive) console.error(`\nYour data is safe in ${archive}. Restore it with: npm run restore -- ${archive}`);
    throw err;
  } finally { await client.close(); }
  console.log(failed ? `\n${failed} check(s) FAILED` : '\nBackup and restore work.');
  if (failed) process.exit(1);
})().catch((err) => { console.error(err.message); process.exit(1); });
