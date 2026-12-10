// Controls the local replica set:  npm run db:start | db:stop | db:status | db:reset
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const cluster = require('./lib/cluster');

const commands = {
  async start() {
    if (!fs.existsSync(path.join(cluster.HOME, 'keyfile'))) throw new Error('The replica set does not exist yet. Run "npm run setup" first.');
    for (const node of cluster.nodes()) console.log(`${node.host}: ${await cluster.startNode(node)}`);
    cluster.printStates(await cluster.waitForHealthy());
  },
  async stop() {
    for (const node of cluster.nodes()) console.log(`${node.host}: ${await cluster.stopNode(node)}`);
  },
  async status() { cluster.printStates(await cluster.states()); },
  async reset() {
    if (!process.argv.includes('--yes')) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      const answer = await new Promise((r) => rl.question(`This permanently deletes the local database in ${cluster.HOME}. Type "delete" to continue: `, r));
      rl.close();
      if (answer.trim() !== 'delete') { console.log('Cancelled.'); return; }
    }
    await commands.stop();
    // Only the files this project creates are removed.
    for (const node of cluster.nodes()) [node.dbpath, node.log, node.pidFile].forEach((p) => fs.rmSync(p, { recursive: true, force: true }));
    ['keyfile', 'cluster.json'].forEach((f) => fs.rmSync(path.join(cluster.HOME, f), { force: true }));
    console.log('Local database deleted. Run "npm run setup" to create it again.');
  }
};

const command = commands[process.argv[2]];
if (!command) { console.error('Usage: node scripts/db.js start | stop | status | reset'); process.exit(1); }
command().catch((err) => { console.error(err.message); process.exit(1); });
