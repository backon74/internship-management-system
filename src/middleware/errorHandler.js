const { HttpError } = require('../utils/helpers');

// Central error handler. Database details and stack traces are never sent to the client.
module.exports = function errorHandler(err, req, res, next) { // eslint-disable-line no-unused-vars
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body is not valid JSON.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request body is too large.' });
  if (err.code === 11000) return res.status(409).json({ error: 'Duplicate record. This entry already exists.' });
  if (err.code === 121) return res.status(400).json({ error: 'Document failed database schema validation.' });

  console.error(err);
  res.status(500).json({ error: 'Internal server error.' });
};
