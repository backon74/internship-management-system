// Runs every test of the project, one after the other:  npm test
// The database and the API must be running. The sample data is reset before each test and at the end.
const { spawnSync } = require('child_process');
const { ROOT } = require('./lib/env');

const npm = (script) => spawnSync('npm', ['run', '--silent', script], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' }).status === 0;
const TESTS = [
  ['API: CRUD, RBAC, validation, transactions, rules', 'test:postman'],
  ['Concurrency', 'test:concurrency'],
  ['Database permissions', 'test:dbrbac'],
  ['Indexes', 'test:indexes'],
  ['Backup and restore', 'test:restore']
];

(async () => {
  const port = process.env.PORT || 3000;
  await fetch(`http://localhost:${port}/api/health`).catch(() => { console.error('The API is not running. Start it with "npm start" in another Terminal.'); process.exit(1); });
  const results = [];
  for (const [title, script] of TESTS) {
    console.log(`\n${'='.repeat(90)}\n${title}\n${'='.repeat(90)}`);
    results.push([title, npm('prepare-data') && npm(script)]);
  }
  npm('prepare-data');
  console.log(`\n${'='.repeat(90)}\nSUMMARY\n${'='.repeat(90)}`);
  results.forEach(([title, ok]) => console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${title}`));
  process.exit(results.every(([, ok]) => ok) ? 0 : 1);
})();
