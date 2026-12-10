const express = require('express');
const { body, param } = require('express-validator');
const { getDb } = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { HttpError, asyncHandler, toId, pick, writeAudit } = require('../utils/helpers');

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
  let result;
  try {
    result = await db.collection('progress_reports').insertOne(doc);
  } catch (err) {
    if (err.code === 11000) throw new HttpError(409, 'You already have a report for this period. Edit that one instead.');
    throw err;
  }
  await writeAudit({ userId: req.user.id, action: status === 'draft' ? 'REPORT_DRAFT' : 'REPORT_SUBMIT', entityType: 'progress_report', entityId: result.insertedId });
  res.status(201).json({ message: 'Progress report saved.', report: { _id: result.insertedId, ...doc } });
}));

// PATCH /api/progress-reports/:id  (owner student) - edit a draft, or correct a report the supervisor returned
router.patch('/:id', authorize('student'), [
  param('id').isMongoId().withMessage('Invalid report id.'),
  body('reportPeriod').optional().isString().trim().isLength({ min: 2, max: 50 }),
  body('activities').optional().isString().trim().isLength({ min: 10, max: 3000 }),
  body('skillsLearned').optional().isArray({ max: 20 }),
  body('skillsLearned.*').isString().trim().isLength({ min: 1, max: 50 }),
  body('challenges').optional().isString().trim().isLength({ max: 2000 }),
  body('status').optional().isIn(['draft', 'submitted'])
], validate, asyncHandler(async (req, res) => {
  const col = getDb().collection('progress_reports');
  const id = toId(req.params.id);
  const changes = pick(req.body, ['reportPeriod', 'activities', 'skillsLearned', 'challenges']);
  const submit = req.body.status === 'submitted';
  if (!submit && Object.keys(changes).length === 0) throw new HttpError(400, 'Nothing to change.');
  if (submit) Object.assign(changes, { status: 'submitted', submittedAt: new Date() });
  let updated;
  try {
    // The status is part of the filter: once a report is submitted it can no longer be edited.
    updated = await col.findOneAndUpdate(
      { _id: id, studentId: req.user.studentId, status: { $in: ['draft', 'returned'] } }, { $set: changes }, { returnDocument: 'after' }
    );
  } catch (err) {
    if (err.code === 11000) throw new HttpError(409, 'You already have a report for this period.');
    throw err;
  }
  if (!updated) {
    const current = await col.findOne({ _id: id, studentId: req.user.studentId }, { projection: { status: 1 } });
    if (!current) throw new HttpError(404, 'Report not found.');
    throw new HttpError(409, `A report with status "${current.status}" can no longer be edited.`);
  }
  await writeAudit({ userId: req.user.id, action: submit ? 'REPORT_SUBMIT' : 'REPORT_EDIT', entityType: 'progress_report', entityId: id });
  res.json({ message: submit ? 'Report submitted.' : 'Report saved.', report: updated });
}));

// PATCH /api/progress-reports/:id/feedback  (assigned academic supervisor, assigned company supervisor)
router.patch('/:id/feedback', authorize('academic_supervisor', 'company_supervisor'), [
  param('id').isMongoId().withMessage('Invalid report id.'),
  body('feedback').isString().trim().isLength({ min: 2, max: 2000 }),
  body('status').isIn(['reviewed', 'returned'])
], validate, asyncHandler(async (req, res) => {
  const db = getDb();
  const id = toId(req.params.id);
  const report = await db.collection('progress_reports').findOne({ _id: id });
  // A draft is private to the student, so for a supervisor it does not exist yet.
  if (!report || report.status === 'draft') throw new HttpError(404, 'Report not found.');
  const role = req.user.role === 'company_supervisor' ? 'supervisorId' : 'academicSupervisorId';
  const placement = await db.collection('placements').findOne({ _id: report.placementId, [role]: req.user.id });
  if (!placement) throw new HttpError(403, 'You can only review reports for placements assigned to you.');
  const updated = await db.collection('progress_reports').findOneAndUpdate(
    { _id: id, status: { $in: ['submitted', 'reviewed'] } },
    { $set: { feedback: req.body.feedback, status: req.body.status, reviewedBy: req.user.id, reviewedAt: new Date() } },
    { returnDocument: 'after' }
  );
  if (!updated) throw new HttpError(409, 'This report was returned to the student and has not been submitted again yet.');
  await writeAudit({ userId: req.user.id, action: 'REPORT_FEEDBACK', entityType: 'progress_report', entityId: id, details: { status: req.body.status } });
  res.json({ message: 'Feedback saved.', report: updated });
}));

module.exports = router;
