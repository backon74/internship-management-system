// Opens mongosh or runs a mongosh script with the right connection string, so no password is typed by hand.
//   node scripts/mongosh.js admin database/count_documents.js     as imsAdmin
//   node scripts/mongosh.js app database/test_db_rbac.js          as imsApp, the API's restricted user
const { spawnSync } = require('child_process');
const { need } = require('./lib/env');

const [who, ...args] = process.argv.slice(2);
const uri = { admin: 'ADMIN_URI', app: 'MONGODB_URI' }[who];
if (!uri) { console.error('Usage: node scripts/mongosh.js admin|app [script.js]'); process.exit(1); }
const r = spawnSync('mongosh', [...(args.length ? ['--quiet'] : []), need(uri), ...args], { stdio: 'inherit' });
process.exit(r.status === null ? 1 : r.status);
