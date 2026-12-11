const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const mongoSanitize = require('express-mongo-sanitize');
const errorHandler = require('./middleware/errorHandler');
const { clusterState } = require('./config/db');

const app = express();

// Security middleware, applied to every request in this order.
// Secure HTTP headers. The Content Security Policy only allows scripts from this server (no inline scripts
// or inline event handlers), which limits the damage of any cross-site scripting bug in the interface.
// Inline style attributes are allowed (helmet's default too) because the interface sets colours and
// animation delays with them; styles cannot execute code.
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      scriptSrcAttr: ["'none'"],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      upgradeInsecureRequests: null // the demo is also served over http://localhost
    }
  },
  // HSTS would make browsers refuse http://localhost:3000 after one visit to the HTTPS port, so it is for production only.
  strictTransportSecurity: process.env.NODE_ENV === 'production'
}));
app.use(cors({ origin: process.env.CORS_ORIGIN || 'http://localhost:3000' })); // only our front end may call the API
app.use(express.json({ limit: '100kb' }));                                  // JSON bodies only, max 100 KB
app.use(mongoSanitize());                                                   // removes keys starting with $ or containing .

app.get('/api/health', (req, res) => {
  const database = clusterState().primary ? 'connected' : 'no primary';
  res.status(database === 'connected' ? 200 : 503).json({ status: database === 'connected' ? 'ok' : 'degraded', database, time: new Date().toISOString() });
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', require('./routes/users'));
app.use('/api/opportunities', require('./routes/opportunities'));
app.use('/api/applications', require('./routes/applications'));
app.use('/api/placements', require('./routes/placements'));
app.use('/api/progress-reports', require('./routes/progressReports'));
app.use('/api/evaluations', require('./routes/evaluations'));
app.use('/api/audit-logs', require('./routes/auditLogs'));
app.use('/api/students', require('./routes/students'));
app.use('/api/companies', require('./routes/companies'));
app.use('/api/stats', require('./routes/stats'));

// Demonstration interface (static files in /public), served from the same origin as the API.
app.use(express.static(path.join(__dirname, '..', 'public'), { index: 'index.html', maxAge: 0 }));

app.use('/api', (req, res) => res.status(404).json({ error: 'Route not found.' }));
app.use((req, res) => res.status(404).sendFile(path.join(__dirname, '..', 'public', 'index.html')));
app.use(errorHandler);

module.exports = app;
