// One-command setup:  npm run setup
// Creates the TLS certificates, starts a three-member replica set, creates the database users and roles,
// the schema, the indexes and the sample data, and writes .env. Safe to run again: finished steps are skipped.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 20 || (major === 20 && minor < 19)) {
  console.error(`Node.js 20.19 or newer is required (you have ${process.version}). Download it from https://nodejs.org`);
  process.exit(1);
}

const { ROOT, DB_NAME } = require('./lib/env');
const cluster = require('./lib/cluster');
const { ensureCerts } = require('./lib/certs');

const secret = (bytes) => crypto.randomBytes(bytes).toString('hex');
const step = (text) => console.log(`\n> ${text}`);
const file = (f) => path.join(ROOT, f);
const read = (f) => (fs.existsSync(file(f)) ? require('dotenv').parse(fs.readFileSync(file(f))) : {});

function writeEnv(hosts) {
  const tls = cluster.config().tls ? '&tls=true&tlsCAFile=certs/ca.pem' : '';
  const uri = (user, pwd, db = '') => `mongodb://${user}:${pwd}@${hosts}/${db}?authSource=admin&replicaSet=${cluster.REPL_SET}${tls}`;
  const oldScripts = read('.env.scripts');
  const old = read('.env');
  const pwd = {
    admin: oldScripts.IMS_ADMIN_PASSWORD || secret(16), app: oldScripts.IMS_APP_PASSWORD || secret(16), backup: oldScripts.IMS_BACKUP_PASSWORD || secret(16)
  };
  fs.writeFileSync(file('.env.scripts'), `# Written by "npm run setup". Used only by command-line scripts, never by the API. Never commit this file.
IMS_ADMIN_PASSWORD=${pwd.admin}
IMS_APP_PASSWORD=${pwd.app}
IMS_BACKUP_PASSWORD=${pwd.backup}
ADMIN_URI="${uri('imsAdmin', pwd.admin, DB_NAME)}"
BACKUP_URI="${uri('imsBackup', pwd.backup)}"
`, { mode: 0o600 });

  if (old.MONGODB_URI && !oldScripts.IMS_APP_PASSWORD) {
    fs.copyFileSync(file('.env'), file('.env.old'));
    console.log('  Your previous .env was saved as .env.old');
  }
  const jwt = old.JWT_SECRET && !old.JWT_SECRET.startsWith('replace_this') ? old.JWT_SECRET : secret(48);
  const text = fs.readFileSync(file('.env.example'), 'utf8')
    .replace(/^#.*\n/, '# Written by "npm run setup". Never commit this file.\n')
    .replace(/^MONGODB_URI=.*$/m, () => `MONGODB_URI="${uri('imsApp', pwd.app, DB_NAME)}"`)
    .replace(/^JWT_SECRET=.*$/m, () => `JWT_SECRET=${jwt}`);
  fs.writeFileSync(file('.env'), text, { mode: 0o600 });
  return pwd;
}

function run(title, cmd, args) {
  console.log(`  ${title}`);
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8' });
  const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
  if (r.status !== 0) throw new Error(`${title} failed:\n${out || r.error}`);
  if (out) console.log(out.split('\n').map((l) => `    ${l}`).join('\n'));
}

(async () => {
  step('Checking the required tools');
  for (const [cmd, why] of [['mongod', 'MongoDB Community Server'], ['mongosh', 'MongoDB Shell']]) {
    if (!cluster.hasCommand(cmd)) throw new Error(`"${cmd}" was not found. Install ${why} (see README.md, step 1) and open a new Terminal window.`);
  }
  console.log(`  Node.js ${process.version}, mongod and mongosh found.`);
  if (!cluster.hasCommand('mongodump')) console.log('  Note: mongodump was not found. Backups need the MongoDB Database Tools (README.md, step 1).');

  step('TLS certificates and replica set key');
  fs.mkdirSync(cluster.HOME, { recursive: true });
  if (!fs.existsSync(cluster.CONFIG)) fs.writeFileSync(cluster.CONFIG, JSON.stringify(cluster.config()));
  if (cluster.config().tls) console.log(ensureCerts() ? '  Created a local certificate authority and a certificate for localhost.' : '  Certificates already exist.');
  else console.log('  TLS is switched off for this replica set (IMS_TLS=off).');
  const keyfile = path.join(cluster.HOME, 'keyfile');
  if (!fs.existsSync(keyfile)) fs.writeFileSync(keyfile, crypto.randomBytes(567).toString('base64'), { mode: 0o400 });

  step('Starting three MongoDB members');
  for (const node of cluster.nodes()) console.log(`  ${node.host}: ${await cluster.startNode(node)}`);

  step('Replica set rs0');
  const first = cluster.nodes()[0];
  const hello = await cluster.withNode(first, (c) => c.db('admin').command({ hello: 1 }));
  if (!hello.setName) {
    await cluster.withNode(first, (c) => c.db('admin').command({ replSetInitiate: {
      _id: cluster.REPL_SET,
      members: cluster.nodes().map((n, i) => ({ _id: i, host: n.host })),
      settings: { electionTimeoutMillis: 3000, heartbeatIntervalMillis: 500 } // fail over within a few seconds
    } }));
    console.log('  Replica set initiated.');
  }
  await cluster.waitForHealthy();
  const primary = await cluster.waitForPrimary();
  console.log(`  Primary elected: ${primary.host}`);

  step('Database users');
  const pwd = writeEnv(cluster.nodes().map((n) => n.host).join(','));
  Object.assign(process.env, read('.env'), read('.env.scripts')); // the scripts started below must see the new values
  const auth = { username: 'imsAdmin', password: pwd.admin };
  const adminWorks = () => cluster.withNode(primary, (c) => c.db('admin').command({ ping: 1 }), auth).then(() => true, () => false);
  if (!(await adminWorks())) {
    // MongoDB's "localhost exception" allows exactly one thing on a new server: creating the first user.
    try {
      await cluster.withNode(primary, (c) => c.db('admin').command({ createUser: 'imsAdmin', pwd: pwd.admin, roles: [{ role: 'root', db: 'admin' }] }));
    } catch (e) {
      throw new Error(`Could not create the administrator (${e.codeName || e.message}). If .env.scripts was deleted, the old passwords are lost: run "npm run db:reset" and then "npm run setup".`);
    }
    console.log('  Created imsAdmin.');
  }
  const sh = path.join(__dirname, 'mongosh.js');
  run('Roles and users:', process.execPath, [sh, 'admin', 'database/create_db_users.js']);
  step('Schema, indexes and sample data');
  run('Schema:', process.execPath, [sh, 'admin', 'database/schema_and_indexes.js']);
  const users = await cluster.withNode(primary, (c) => c.db(DB_NAME).collection('users').estimatedDocumentCount(), auth);
  if (users === 0) run('Data:', process.execPath, [file('database/seed_internship_management.js')]);
  else console.log('  Data: kept (use "npm run prepare-data" to reset it to the sample data).');

  cluster.printStates(await cluster.states());
  console.log('Setup complete. Start the application with:  npm start\nThen open http://localhost:3000');
})().catch((err) => { console.error(`\nSetup stopped: ${err.message}`); process.exit(1); });
