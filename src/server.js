require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const https = require('https');

for (const name of ['MONGODB_URI', 'JWT_SECRET']) {
  if (!process.env[name]) {
    console.error(`Missing ${name} in .env (run "npm run setup" first).`);
    process.exit(1);
  }
}
if (process.env.JWT_SECRET.length < 32) {
  console.error('JWT_SECRET must be at least 32 characters long.');
  process.exit(1);
}

const app = require('./app');
const { connectDB, closeDB } = require('./config/db');

const PORT = Number(process.env.PORT || 3000);

const HTTPS = process.env.HTTPS === 'true' || process.argv.includes('--https');
const HTTPS_PORT = Number(process.env.HTTPS_PORT || 3443);

function listen(server, port, text) {
  server.listen(port, () => console.log(text));
  server.on('error', (err) => {
    console.error(err.code === 'EADDRINUSE' ? `Port ${port} is already in use. Is the application already running in another Terminal?` : err.message);
    process.exit(1);
  });
}

connectDB()
  .then(() => {
    listen(require('http').createServer(app), PORT, `Internship Management System running on http://localhost:${PORT}`);
    if (HTTPS) {
      const cert = (f) => fs.readFileSync(path.join(__dirname, '..', 'certs', f));
      listen(https.createServer({ key: cert('server.key'), cert: cert('server.crt'), minVersion: 'TLSv1.2' }, app), HTTPS_PORT, `Encrypted (TLS) on https://localhost:${HTTPS_PORT}`);
    }
  })
  .catch((err) => {
    console.error('Could not connect to MongoDB:', err.message);
    console.error('Start the database with "npm run db:start" (or "npm run setup" the first time), then try again.');
    process.exit(1);
  });

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await closeDB();
    console.log('MongoDB connection closed.');
    process.exit(0);
  });
}
