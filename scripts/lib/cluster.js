// Starts, stops and inspects the local three-member MongoDB replica set (rs0).
// Data, logs and the keyfile live in ~/ims-mongo/cluster, outside the project folder.
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { spawn, spawnSync, execFileSync } = require('child_process');
const { MongoClient } = require('mongodb');
const { ROOT } = require('./env');

const HOME = process.env.IMS_HOME || path.join(os.homedir(), 'ims-mongo', 'cluster');
const CERTS = path.join(ROOT, 'certs');
const CONFIG = path.join(HOME, 'cluster.json');
const REPL_SET = 'rs0';
const WINDOWS = process.platform === 'win32';

// Ports and TLS are fixed when the replica set is first created (npm run setup).
function config() {
  if (fs.existsSync(CONFIG)) return JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
  return {
    ports: (process.env.IMS_PORTS || '27017,27018,27019').split(',').map(Number),
    tls: process.env.IMS_TLS !== 'off'
  };
}
const nodes = () => config().ports.map((port, i) => ({
  n: i + 1, port, host: `localhost:${port}`,
  dbpath: path.join(HOME, `node${i + 1}`), log: path.join(HOME, `node${i + 1}.log`), pidFile: path.join(HOME, `node${i + 1}.pid`)
}));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hasCommand = (cmd, arg = '--version') => { try { return spawnSync(cmd, [arg], { encoding: 'utf8', shell: WINDOWS }).status === 0; } catch { return false; } };

function portOpen(port) {
  return new Promise((resolve) => {
    const s = net.connect({ port, host: '127.0.0.1' });
    s.setTimeout(800);
    s.on('connect', () => { s.destroy(); resolve(true); });
    s.on('timeout', () => { s.destroy(); resolve(false); });
    s.on('error', () => resolve(false));
  });
}

// Returns the pid of OUR mongod for this node, or null. The command line is checked as well,
// because after a restart the saved pid could belong to a completely different program.
function pidOf(node) {
  let pid;
  try { pid = Number(fs.readFileSync(node.pidFile, 'utf8')); } catch { return null; }
  try {
    if (WINDOWS) return execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/NH'], { encoding: 'utf8' }).includes('mongod') ? pid : null;
    const cmd = execFileSync('ps', ['-ww', '-p', String(pid), '-o', 'args='], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return cmd.includes('mongod') && cmd.includes(node.dbpath) ? pid : null;
  } catch { return null; }
}

function lastLogProblem(node) {
  try {
    const lines = fs.readFileSync(node.log, 'utf8').trim().split('\n').slice(-60);
    return lines.map((l) => { try { return JSON.parse(l); } catch { return null; } })
      .filter((l) => l && (l.s === 'E' || l.s === 'F')).slice(-3)
      .map((l) => `${l.msg}${l.attr && l.attr.error ? ` (${JSON.stringify(l.attr.error)})` : ''}`).join('\n  ');
  } catch { return ''; }
}

async function startNode(node) {
  if (pidOf(node) && await portOpen(node.port)) return 'already running';
  if (await portOpen(node.port)) {
    throw new Error(`Port ${node.port} is already used by another program, probably an older mongod.\n`
      + 'Stop it first: press Ctrl+C in the Terminal window that runs mongod, then try again.');
  }
  fs.mkdirSync(node.dbpath, { recursive: true });
  const args = ['--dbpath', node.dbpath, '--port', String(node.port), '--bind_ip', 'localhost', '--replSet', REPL_SET,
    '--keyFile', path.join(HOME, 'keyfile'), '--auth', '--wiredTigerCacheSizeGB', '0.25', '--oplogSize', '128',
    '--logpath', node.log, '--logappend'];
  if (config().tls) {
    args.push('--tlsMode', 'requireTLS', '--tlsCertificateKeyFile', path.join(CERTS, 'server.pem'),
      '--tlsCAFile', path.join(CERTS, 'ca.pem'), '--tlsAllowConnectionsWithoutCertificates');
  }
  const child = spawn('mongod', args, { detached: true, stdio: 'ignore' });
  let exited = null;
  child.on('error', (e) => { exited = e.message; });
  child.on('exit', (code) => { exited = `exit code ${code}`; });
  child.unref();
  if (child.pid) fs.writeFileSync(node.pidFile, String(child.pid));
  for (let i = 0; i < 120; i++) {
    if (exited) throw new Error(`mongod on port ${node.port} stopped (${exited}).\n  ${lastLogProblem(node) || `See ${node.log}`}`);
    if (await portOpen(node.port)) return 'started';
    await sleep(250);
  }
  throw new Error(`mongod on port ${node.port} did not start within 30 seconds. See ${node.log}`);
}

async function stopNode(node, signal = 'SIGTERM') {
  const pid = pidOf(node);
  if (!pid) return 'not running';
  process.kill(pid, signal);
  for (let i = 0; i < 120 && pidOf(node); i++) await sleep(250);
  if (pidOf(node)) throw new Error(`mongod on port ${node.port} (pid ${pid}) did not stop.`);
  try { fs.unlinkSync(node.pidFile); } catch { /* already gone */ }
  return 'stopped';
}

const tlsOptions = () => (config().tls ? { tls: true, tlsCAFile: path.join(CERTS, 'ca.pem') } : {});

// Direct connection to one member, optionally with a username and password.
async function withNode(node, fn, auth) {
  const client = new MongoClient(`mongodb://${node.host}/?directConnection=true`, {
    ...tlsOptions(), ...(auth ? { auth, authSource: 'admin' } : {}), serverSelectionTimeoutMS: 2000, connectTimeoutMS: 2000
  });
  try { await client.connect(); return await fn(client); } finally { await client.close(); }
}

// "hello" needs no login, so the state of every member can be shown without a password.
async function stateOf(node) {
  if (!(await portOpen(node.port))) return 'DOWN';
  try {
    return await withNode(node, async (c) => {
      const h = await c.db('admin').command({ hello: 1 });
      if (!h.setName) return 'NOT INITIATED';
      return h.isWritablePrimary ? 'PRIMARY' : h.secondary ? 'SECONDARY' : 'STARTING';
    });
  } catch { return 'UNREACHABLE'; }
}
const states = () => Promise.all(nodes().map(async (node) => ({ ...node, state: await stateOf(node), pid: pidOf(node) })));

async function waitForPrimary(timeoutMs = 45000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const p = (await states()).find((s) => s.state === 'PRIMARY');
    if (p) return p;
    await sleep(300);
  }
  throw new Error('No primary was elected. Run "npm run db:status" to check the members.');
}
async function waitForHealthy(timeoutMs = 60000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const s = await states();
    if (s.filter((x) => x.state === 'PRIMARY').length === 1 && s.every((x) => ['PRIMARY', 'SECONDARY'].includes(x.state))) return s;
    await sleep(400);
  }
  throw new Error('Not every replica set member became healthy. Run "npm run db:status".');
}

function printStates(list) {
  console.log('\n  Member            State        Process');
  console.log('  ----------------  -----------  -------');
  list.forEach((s) => console.log(`  ${s.host.padEnd(16)}  ${s.state.padEnd(11)}  ${s.pid ? `pid ${s.pid}` : '-'}`));
  console.log('');
}

module.exports = { HOME, CERTS, CONFIG, REPL_SET, config, nodes, sleep, hasCommand, portOpen, startNode, stopNode, withNode, states, waitForPrimary, waitForHealthy, printStates };
