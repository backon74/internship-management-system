const express = require('express');
const { body, param } = require('express-validator');
const { getDb } = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { HttpError, asyncHandler, toId, writeAudit } = require('../utils/helpers');

const router = express.Router();
router.use(authenticate);

const score = (field) => body(field).isInt({ min: 0, max: 100 }).withMessage(`${field} must be a whole number from 0 to 100.`).toInt();

// POST /api/evaluations  (company supervisor, own active or completed placement only)
router.post('/', authorize('company_supervisor'), [
  body('placementId').isMongoId().withMessage('Invalid placement id.'),
  score('technicalSkillsScore'), score('communicationScore'), score('professionalismScore'),
  body('overallComments').isString().trim().isLength({ min: 5, max: 2000 }),
  body('status').optional().isIn(['draft', 'submitted'])
], validate, asyncHandler(async (req, res) => {
  const db = getDb();
  const placementId = toId(req.body.placementId);
  const placement = await db.collection('placements').findOne({ _id: placementId, supervisorId: req.user.id });
  if (!placement) throw new HttpError(403, 'You can only evaluate placements assigned to you.');
  if (!['active', 'completed'].includes(placement.status)) throw new HttpError(400, 'Only active or completed placements can be evaluated.');
  if (await db.collection('evaluations').findOne({ placementId })) throw new HttpError(409, 'This placement already has an evaluation.');

  const { technicalSkillsScore: t, communicationScore: c, professionalismScore: p } = req.body;
  const status = req.body.status || 'submitted';
  const doc = {
    placementId, supervisorId: req.user.id, technicalSkillsScore: t, communicationScore: c, professionalismScore: p,
    overallComments: req.body.overallComments, totalScore: Math.round(((t + c + p) / 3) * 100) / 100,
    submittedAt: status === 'submitted' ? new Date() : null, status
  };
  const result = await db.collection('evaluations').insertOne(doc);
  await writeAudit({ userId: req.user.id, action: 'EVALUATION_SUBMIT', entityType: 'evaluation', entityId: result.insertedId });
  res.status(201).json({ message: 'Evaluation saved.', evaluation: { _id: result.insertedId, ...doc } });
}));

// GET /api/evaluations/placement/:placementId
router.get('/placement/:placementId', [param('placementId').isMongoId().withMessage('Invalid placement id.')], validate, asyncHandler(async (req, res) => {
  const db = getDb();
  const placementId = toId(req.params.placementId);
  const placement = await db.collection('placements').findOne({ _id: placementId });
  const allowed = placement && (
    ['administrator', 'coordinator'].includes(req.user.role) ||
    (req.user.role === 'company_supervisor' && placement.supervisorId.equals(req.user.id)) ||
    (req.user.role === 'student' && placement.studentId.equals(req.user.studentId))
  );
  if (!allowed) throw new HttpError(404, 'Placement not found.');

  const filter = { placementId };
  if (req.user.role === 'student') filter.status = 'submitted'; // students only see submitted evaluations
  const evaluation = await db.collection('evaluations').findOne(filter);
  if (!evaluation) throw new HttpError(404, 'No evaluation found for this placement.');
  res.json(evaluation);
}));

module.exports = router;
