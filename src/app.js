const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const mongoSanitize = require('express-mongo-sanitize');
const errorHandler = require('./middleware/errorHandler');

const app = express();

// Security middleware, applied to every request in this order.
app.use(helmet());                                                          // secure HTTP headers
app.use(cors({ origin: process.env.CORS_ORIGIN || 'http://localhost:5173' })); // only our front end may call the API
app.use(express.json({ limit: '100kb' }));                                  // JSON bodies only, max 100 KB
app.use(mongoSanitize());                                                   // removes keys starting with $ or containing .

app.get('/api/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', require('./routes/users'));
app.use('/api/opportunities', require('./routes/opportunities'));
app.use('/api/applications', require('./routes/applications'));
app.use('/api/placements', require('./routes/placements'));
app.use('/api/progress-reports', require('./routes/progressReports'));
app.use('/api/evaluations', require('./routes/evaluations'));
app.use('/api/audit-logs', require('./routes/auditLogs'));

app.use((req, res) => res.status(404).json({ error: 'Route not found.' }));
app.use(errorHandler);

module.exports = app;
