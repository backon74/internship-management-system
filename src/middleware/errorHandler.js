const { HttpError } = require('../utils/helpers');

// Central error handler. Database details and stack traces are never sent to the client.
module.exports = function errorHandler(err, req, res, next) { // eslint-disable-line no-unused-vars
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body is not valid JSON.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request body is too large.' });
  if (err.code === 11000) return res.status(409).json({ error: 'Duplicate record. This entry already exists.' });
  if (err.code === 121) return res.status(400).json({ error: 'Document failed database schema validation.' });

  // The replica set has no primary right now (for example during a failover): ask the client to try again.
  const STEPPING_DOWN = [91, 189, 10107, 11600, 11602, 13435, 13436];
  if (['MongoServerSelectionError', 'MongoNetworkError', 'MongoNetworkTimeoutError', 'MongoPoolClearedError'].includes(err.name) || STEPPING_DOWN.includes(err.code)) {
    console.error(`Database unavailable: ${err.message}`);
    return res.status(503).set('Retry-After', '2').json({ error: 'The database is temporarily unavailable. Please try again in a moment.' });
  }

  console.error(err);
  res.status(500).json({ error: 'Internal server error.' });
};
