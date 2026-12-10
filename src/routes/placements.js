const express = require('express');
const { body, param, query } = require('express-validator');
const { getDb } = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { HttpError, asyncHandler, toId, writeAudit } = require('../utils/helpers');
const { studentLookup, companyLookup, userLookup } = require('../utils/lookups');

const STATUSES = ['scheduled', 'active', 'completed', 'terminated'];
const withNames = [...studentLookup(), ...companyLookup(), ...userLookup('supervisorId', 'supervisor')];

const router = express.Router();
router.use(authenticate);

// Returns true if the user may see this placement (ownership / assignment check).
function canAccess(user, placement) {
  if (['administrator', 'coordinator'].includes(user.role)) return true;
  if (user.role === 'student') return placement.studentId.equals(user.studentId);
  if (user.role === 'company_supervisor') return placement.supervisorId.equals(user.id);
  if (user.role === 'academic_supervisor') return true; // academic supervisors monitor student progress
  return false;
}

// GET /api/placements/my  (student: own placements, company supervisor: assigned placements)
router.get('/my', authorize('student', 'company_supervisor'), asyncHandler(async (req, res) => {
  const filter = req.user.role === 'student' ? { studentId: req.user.studentId } : { supervisorId: req.user.id };
  const data = await getDb().collection('placements').aggregate([{ $match: filter }, { $sort: { startDate: 1 } }, ...withNames]).toArray();
  res.json({ total: data.length, data });
}));

// GET /api/placements?status=  (administrator, coordinator, academic supervisor) - all placements with names
router.get('/', authorize('administrator', 'coordinator', 'academic_supervisor'), [
  query('status').optional().isIn(STATUSES)
], validate, asyncHandler(async (req, res) => {
  const filter = req.query.status ? { status: req.query.status } : {};
  const data = await getDb().collection('placements').aggregate([
    { $match: filter }, { $sort: { startDate: 1 } }, { $limit: 100 }, ...withNames
  ]).toArray();
  res.json({ total: data.length, data });
}));

// GET /api/placements/:id
router.get('/:id', [param('id').isMongoId().withMessage('Invalid placement id.')], validate, asyncHandler(async (req, res) => {
  const [placement] = await getDb().collection('placements').aggregate([{ $match: { _id: toId(req.params.id) } }, ...withNames]).toArray();
  if (!placement || !canAccess(req.user, placement)) throw new HttpError(404, 'Placement not found.');
  res.json(placement);
}));

// PATCH /api/placements/:id/status  (coordinator, administrator, assigned company supervisor)
router.patch('/:id/status', authorize('coordinator', 'administrator', 'company_supervisor'), [
  param('id').isMongoId().withMessage('Invalid placement id.'),
  body('status').isIn(STATUSES)
], validate, asyncHandler(async (req, res) => {
  const db = getDb();
  const id = toId(req.params.id);
  const placement = await db.collection('placements').findOne({ _id: id });
  if (!placement) throw new HttpError(404, 'Placement not found.');

  if (req.user.role === 'company_supervisor') {
    if (!placement.supervisorId.equals(req.user.id)) {
      await writeAudit({ userId: req.user.id, action: 'ACCESS_DENIED', entityType: 'placement', entityId: id, result: 'failure' });
      throw new HttpError(403, 'You can only update placements that are assigned to you.');
    }
    if (!['active', 'completed'].includes(req.body.status)) {
      throw new HttpError(403, 'Company supervisors can only set a placement to active or completed.');
    }
  }
  const updated = await db.collection('placements').findOneAndUpdate(
    { _id: id }, { $set: { status: req.body.status, updatedAt: new Date() } }, { returnDocument: 'after' }
  );
  await writeAudit({ userId: req.user.id, action: 'PLACEMENT_STATUS_CHANGE', entityType: 'placement', entityId: id, details: { status: req.body.status } });
  res.json({ message: 'Placement status updated.', placement: updated });
}));

// GET /api/placements/:id/reports  - uses index { placementId: 1, submittedAt: 1 }
router.get('/:id/reports', [param('id').isMongoId().withMessage('Invalid placement id.')], validate, asyncHandler(async (req, res) => {
  const db = getDb();
  const placement = await db.collection('placements').findOne({ _id: toId(req.params.id) });
  if (!placement || !canAccess(req.user, placement)) throw new HttpError(404, 'Placement not found.');
  const data = await db.collection('progress_reports').find({ placementId: placement._id }).sort({ submittedAt: 1 }).toArray();
  res.json({ total: data.length, data });
}));

module.exports = router;
