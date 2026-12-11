// Failover demonstration:  npm run demo:failover
// Writes to the database five times a second, crashes the primary in the middle, and then checks
// that every write MongoDB confirmed still exists on the new primary. Finally it repairs the replica set.
const { MongoClient } = require('mongodb');
const { DB_NAME, need, assertLocal } = require('./lib/env');
const cluster = require('./lib/cluster');

const COLLECTION = 'failover_demo'; // a temporary collection, removed at the end
const t0 = Date.now();
const say = (text) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s] ${text}`);

(async () => {
  assertLocal(need('ADMIN_URI'));
  cluster.printStates(await cluster.waitForHealthy());
  const client = new MongoClient(need('ADMIN_URI'), { writeConcern: { w: 'majority' }, retryWrites: true, heartbeatFrequencyMS: 500, serverSelectionTimeoutMS: 15000 });
  await client.connect();
  const col = client.db(DB_NAME).collection(COLLECTION);
  await col.deleteMany({});

  let running = true; let confirmed = 0; let retries = 0; let last = Date.now(); let longest = 0;
  const writer = (async () => {
    for (let n = 1; running; n++) {
      // The driver retries a write once by itself. If that fails too, the application tries again. This is safe
      // because the _id is fixed: a write that did get through is rejected as a duplicate instead of stored twice.
      for (;;) {
        try { await col.insertOne({ _id: n, at: new Date() }); break; } catch (err) {
          if (err.code === 11000) break;
          retries++;
          await cluster.sleep(300);
        }
      }
      confirmed++;
      longest = Math.max(longest, Date.now() - last);
      last = Date.now();
      await cluster.sleep(200);
    }
  })();

  let crashed;
  try {
    say('Writing to the database five times a second ...');
    await cluster.sleep(3000);
    crashed = await cluster.waitForPrimary();
    say(`${confirmed} writes confirmed so far. CRASHING the primary (${crashed.host}) now.`);
    await cluster.stopNode(crashed, 'SIGKILL'); // no clean shutdown, like a power cut
    const next = await cluster.waitForPrimary();
    say(`New primary elected: ${next.host}`);
    await cluster.sleep(4000);
    running = false;
    await writer;
    say(`Writing stopped after ${confirmed} confirmed writes.`);

    const found = await col.countDocuments({}, { readConcern: { level: 'majority' } });
    console.log(`\n  Writes confirmed before and after the crash: ${confirmed}`);
    console.log(`  Writes found on the new primary:             ${found}`);
    console.log(`  Confirmed writes lost:                       ${Math.max(0, confirmed - found)}`);
    console.log(`  Writes the application had to repeat:        ${retries}`);
    console.log(`  Longest pause seen by the application:       ${(longest / 1000).toFixed(1)} seconds`);
    if (found < confirmed) process.exitCode = 1;
    console.log('');
    cluster.printStates(await cluster.states());
  } finally {
    running = false;
    await writer.catch(() => {});
    if (crashed) { say(`Restarting ${crashed.host} ...`); await cluster.startNode(crashed); }
    const states = await cluster.waitForHealthy();
    say('The crashed member is back and has copied the writes it missed.');
    cluster.printStates(states);
    await col.drop().catch(() => {});
    await client.close();
  }
})().catch((err) => { console.error(err.message); process.exit(1); });
