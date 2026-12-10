const { ObjectId } = require('mongodb');
const { getDb } = require('../config/db');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Wraps async route handlers so thrown errors reach the error handler.
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const toId = (value) => new ObjectId(String(value));

// Escapes regex special characters so user search text is matched literally.
const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Copies only the allowed fields that are present in the request body (field allow-listing).
function pick(source, allowedFields) {
  const result = {};
  for (const field of allowedFields) {
    if (source[field] !== undefined) result[field] = source[field];
  }
  return result;
}

// Writes an audit log entry. Inside a transaction the error is re-thrown so the transaction aborts.
// userId is null only for a failed login with an email that does not exist.
async function writeAudit({ userId = null, action, entityType, entityId = null, result = 'success', details = {} }, session) {
  const entry = { userId, action, entityType, entityId, timestamp: new Date(), result, details };
  try {
    await getDb().collection('audit_logs').insertOne(entry, session ? { session } : {});
  } catch (err) {
    if (session) throw err;
    console.error('Audit log write failed:', err.message);
  }
}

module.exports = { HttpError, asyncHandler, toId, escapeRegex, pick, writeAudit };
