const express = require('express');
const { body, param, query } = require('express-validator');
const { getDb } = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { HttpError, asyncHandler, toId, writeAudit } = require('../utils/helpers');
const { studentLookup, companyLookup, userLookup } = require('../utils/lookups');

const STATUSES = ['scheduled', 'active', 'completed', 'terminated'];
// Allowed status changes. Completed and terminated are final.
const NEXT = { scheduled: ['active', 'terminated'], active: ['completed', 'terminated'], completed: [], terminated: [] };
const withNames = [
  ...studentLookup(), ...companyLookup(), ...userLookup('supervisorId', 'supervisor'), ...userLookup('academicSupervisorId', 'academicSupervisor')
];

const router = express.Router();
router.use(authenticate);

// Returns true if the user may see this placement (ownership / assignment check).
function canAccess(user, placement) {
  if (['administrator', 'coordinator'].includes(user.role)) return true;
  if (user.role === 'student') return placement.studentId.equals(user.studentId);
  if (user.role === 'company_supervisor') return placement.supervisorId.equals(user.id);
  if (user.role === 'academic_supervisor') return placement.academicSupervisorId.equals(user.id);
  return false;
}

// GET /api/placements/my  (student: own placements, company supervisor: assigned placements)
router.get('/my', authorize('student', 'company_supervisor'), asyncHandler(async (req, res) => {
  const filter = req.user.role === 'student' ? { studentId: req.user.studentId } : { supervisorId: req.user.id };
  const data = await getDb().collection('placements').aggregate([{ $match: filter }, { $sort: { startDate: 1 } }, ...withNames]).toArray();
  res.json({ total: data.length, data });
}));

// GET /api/placements?status=  (administrator, coordinator: all placements; academic supervisor: assigned students only)
router.get('/', authorize('administrator', 'coordinator', 'academic_supervisor'), [
  query('status').optional().isIn(STATUSES)
], validate, asyncHandler(async (req, res) => {
  const filter = req.query.status ? { status: req.query.status } : {};
  if (req.user.role === 'academic_supervisor') filter.academicSupervisorId = req.user.id;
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
  const from = STATUSES.filter((s) => NEXT[s].includes(req.body.status));
  // The current status is part of the filter, so the check and the update are one atomic step.
  const updated = await db.collection('placements').findOneAndUpdate(
    { _id: id, status: { $in: from } }, { $set: { status: req.body.status, updatedAt: new Date() } }, { returnDocument: 'after' }
  );
  if (!updated) throw new HttpError(409, `A placement cannot change from "${placement.status}" to "${req.body.status}".`);
  await writeAudit({ userId: req.user.id, action: 'PLACEMENT_STATUS_CHANGE', entityType: 'placement', entityId: id, details: { status: req.body.status } });
  res.json({ message: 'Placement status updated.', placement: updated });
}));

// PATCH /api/placements/:id/supervisors  (coordinator, administrator) - reassign a scheduled or active placement
router.patch('/:id/supervisors', authorize('coordinator', 'administrator'), [
  param('id').isMongoId().withMessage('Invalid placement id.'),
  body('supervisorId').optional().isMongoId().withMessage('Invalid company supervisor id.'),
  body('academicSupervisorId').optional().isMongoId().withMessage('Invalid academic supervisor id.')
], validate, asyncHandler(async (req, res) => {
  const db = getDb();
  const id = toId(req.params.id);
  const placement = await db.collection('placements').findOne({ _id: id });
  if (!placement) throw new HttpError(404, 'Placement not found.');
  const changes = {};
  if (req.body.supervisorId) {
    const user = await db.collection('users').findOne({ _id: toId(req.body.supervisorId), role: 'company_supervisor', isActive: true, companyId: placement.companyId });
    if (!user) throw new HttpError(400, 'supervisorId must belong to an active supervisor of the same company.');
    changes.supervisorId = user._id;
  }
  if (req.body.academicSupervisorId) {
    const user = await db.collection('users').findOne({ _id: toId(req.body.academicSupervisorId), role: 'academic_supervisor', isActive: true });
    if (!user) throw new HttpError(400, 'academicSupervisorId must belong to an active academic supervisor.');
    changes.academicSupervisorId = user._id;
  }
  if (Object.keys(changes).length === 0) throw new HttpError(400, 'Provide supervisorId or academicSupervisorId.');
  const updated = await db.collection('placements').findOneAndUpdate(
    { _id: id, status: { $in: ['scheduled', 'active'] } }, { $set: { ...changes, updatedAt: new Date() } }, { returnDocument: 'after' }
  );
  if (!updated) throw new HttpError(409, 'Only scheduled or active placements can be reassigned.');
  await writeAudit({ userId: req.user.id, action: 'PLACEMENT_REASSIGN', entityType: 'placement', entityId: id, details: changes });
  res.json({ message: 'Supervisors updated.', placement: updated });
}));

// GET /api/placements/:id/reports  - uses index { placementId: 1, submittedAt: 1 }
router.get('/:id/reports', [param('id').isMongoId().withMessage('Invalid placement id.')], validate, asyncHandler(async (req, res) => {
  const db = getDb();
  const placement = await db.collection('placements').findOne({ _id: toId(req.params.id) });
  if (!placement || !canAccess(req.user, placement)) throw new HttpError(404, 'Placement not found.');
  const filter = { placementId: placement._id };
  if (req.user.role !== 'student') filter.status = { $ne: 'draft' }; // a draft is private to the student who writes it
  const data = await db.collection('progress_reports').find(filter).sort({ submittedAt: 1 }).toArray();
  res.json({ total: data.length, data });
}));

module.exports = router;
