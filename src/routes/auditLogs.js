const express = require('express');
const { query } = require('express-validator');
const { getDb } = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { asyncHandler, toId } = require('../utils/helpers');

const router = express.Router();

// GET /api/audit-logs  (administrator, read-only: there are no update or delete routes for audit logs)
router.get('/', authenticate, authorize('administrator'), [
  query('userId').optional().isMongoId(),
  query('action').optional().isString().trim().matches(/^[A-Z_]{2,40}$/),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt()
], validate, asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.userId) filter.userId = toId(req.query.userId);
  if (req.query.action) filter.action = req.query.action;
  // Every combination has an index: { timestamp }, { userId, timestamp } and { action, timestamp }.
  const data = await getDb().collection('audit_logs').find(filter).sort({ timestamp: -1 }).limit(req.query.limit || 20).toArray();
  res.json({ total: data.length, data });
}));

module.exports = router;
