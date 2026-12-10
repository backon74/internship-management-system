// Loads the environment for command-line scripts.
//   .env          settings of the API (connects as imsApp). The API only ever reads this file.
//   .env.scripts  administrator and backup connection strings. Only scripts read this file, so a
//                 compromised API process never holds an administrator password.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
process.chdir(ROOT); // tlsCAFile in the connection strings is relative to the project folder
require('dotenv').config({ path: path.join(ROOT, '.env'), quiet: true });
require('dotenv').config({ path: path.join(ROOT, '.env.scripts'), quiet: true });

const DB_NAME = process.env.DB_NAME || 'internship_management';

function need(name) {
  if (!process.env[name]) {
    const file = name === 'MONGODB_URI' ? '.env' : '.env.scripts';
    console.error(`Missing ${name} in ${file}. Run "npm run setup" first.`);
    process.exit(1);
  }
  return process.env[name];
}

// Safety check for scripts that delete data: they only run against a local test database.
function assertLocal(uri) {
  const hosts = uri.replace(/^mongodb(\+srv)?:\/\//, '').split('/')[0].split('@').pop().split(',');
  if (!hosts.every((h) => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(h))) {
    console.error('Refusing to run: this script resets data and only works on a local database.');
    process.exit(1);
  }
}

module.exports = { ROOT, DB_NAME, need, assertLocal, exists: (f) => fs.existsSync(path.join(ROOT, f)) };
