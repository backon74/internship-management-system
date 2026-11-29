const express = require('express');
const { body, param } = require('express-validator');
const { getDb } = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { HttpError, asyncHandler, toId, writeAudit } = require('../utils/helpers');

const router = express.Router();
router.use(authenticate);

// POST /api/progress-reports  (student, own active placement only)
router.post('/', authorize('student'), [
  body('placementId').isMongoId().withMessage('Invalid placement id.'),
  body('reportPeriod').isString().trim().isLength({ min: 2, max: 50 }),
  body('activities').isString().trim().isLength({ min: 10, max: 3000 }),
  body('skillsLearned').optional().isArray({ max: 20 }),
  body('skillsLearned.*').isString().trim().isLength({ min: 1, max: 50 }),
  body('challenges').optional().isString().trim().isLength({ max: 2000 }),
  body('status').optional().isIn(['draft', 'submitted'])
], validate, asyncHandler(async (req, res) => {
  const db = getDb();
  const placementId = toId(req.body.placementId);
  const placement = await db.collection('placements').findOne({ _id: placementId, studentId: req.user.studentId });
  if (!placement) throw new HttpError(404, 'Placement not found.');
  if (placement.status !== 'active') throw new HttpError(400, 'Progress reports can only be submitted for an active placement.');

  const status = req.body.status || 'submitted';
  const doc = {
    placementId, studentId: req.user.studentId, reportPeriod: req.body.reportPeriod,
    activities: req.body.activities, skillsLearned: req.body.skillsLearned || [],
    challenges: req.body.challenges || '', status,
    submittedAt: status === 'submitted' ? new Date() : null, reviewedBy: null, feedback: null
  };
  const result = await db.collection('progress_reports').insertOne(doc);
  await writeAudit({ userId: req.user.id, action: 'REPORT_SUBMIT', entityType: 'progress_report', entityId: result.insertedId });
  res.status(201).json({ message: 'Progress report saved.', report: { _id: result.insertedId, ...doc } });
}));

// PATCH /api/progress-reports/:id/feedback  (academic supervisor, assigned company supervisor)
router.patch('/:id/feedback', authorize('academic_supervisor', 'company_supervisor'), [
  param('id').isMongoId().withMessage('Invalid report id.'),
  body('feedback').isString().trim().isLength({ min: 2, max: 2000 }),
  body('status').isIn(['reviewed', 'returned'])
], validate, asyncHandler(async (req, res) => {
  const db = getDb();
  const id = toId(req.params.id);
  const report = await db.collection('progress_reports').findOne({ _id: id });
  if (!report) throw new HttpError(404, 'Report not found.');
  if (report.status === 'draft') throw new HttpError(400, 'A draft report cannot be reviewed.');
  if (req.user.role === 'company_supervisor') {
    const placement = await db.collection('placements').findOne({ _id: report.placementId, supervisorId: req.user.id });
    if (!placement) throw new HttpError(403, 'You can only review reports for placements assigned to you.');
  }
  const updated = await db.collection('progress_reports').findOneAndUpdate(
    { _id: id },
    { $set: { feedback: req.body.feedback, status: req.body.status, reviewedBy: req.user.id, reviewedAt: new Date() } },
    { returnDocument: 'after' }
  );
  await writeAudit({ userId: req.user.id, action: 'REPORT_FEEDBACK', entityType: 'progress_report', entityId: id, details: { status: req.body.status } });
  res.json({ message: 'Feedback saved.', report: updated });
}));

module.exports = router;
