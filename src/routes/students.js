const express = require('express');
const { body } = require('express-validator');
const { getDb } = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { HttpError, asyncHandler, pick, writeAudit } = require('../utils/helpers');

const router = express.Router();
const UPDATABLE = ['major', 'academicYear', 'phone', 'skills', 'availability'];

router.use(authenticate, authorize('student'));

// GET /api/students/me  (student) - own profile joined with the account name and email
router.get('/me', asyncHandler(async (req, res) => {
  if (!req.user.studentId) throw new HttpError(404, 'No student profile is linked to this account.');
  const [profile] = await getDb().collection('students').aggregate([
    { $match: { _id: req.user.studentId } },
    { $lookup: { from: 'users', localField: 'userId', foreignField: '_id', as: 'u', pipeline: [{ $project: { fullName: 1, email: 1 } }] } },
    { $set: { fullName: { $first: '$u.fullName' }, email: { $first: '$u.email' } } },
    { $project: { u: 0 } }
  ]).toArray();
  res.json(profile);
}));

// PATCH /api/students/me  (student) - studentNumber and userId can never be changed by the student
router.patch('/me', [
  body('major').optional().isString().trim().isLength({ min: 2, max: 100 }),
  body('academicYear').optional().isIn(['Year 1', 'Year 2', 'Year 3', 'Year 4']),
  body('phone').optional().isString().trim().matches(/^\+?[0-9 ]{7,20}$/).withMessage('Phone must be 7-20 digits.'),
  body('skills').optional().isArray({ max: 20 }),
  body('skills.*').isString().trim().isLength({ min: 1, max: 50 }),
  body('availability').optional().isObject(),
  body('availability.startDate').optional().isISO8601().toDate(),
  body('availability.endDate').optional().isISO8601().toDate()
    .custom((end, { req }) => !req.body.availability.startDate || end > req.body.availability.startDate)
    .withMessage('Availability end date must be after the start date.')
], validate, asyncHandler(async (req, res) => {
  const changes = pick(req.body, UPDATABLE);
  if (changes.availability) changes.availability = pick(changes.availability, ['startDate', 'endDate']);
  if (Object.keys(changes).length === 0) throw new HttpError(400, `Provide at least one of: ${UPDATABLE.join(', ')}.`);

  const updated = await getDb().collection('students').findOneAndUpdate(
    { _id: req.user.studentId },
    { $set: changes },
    { returnDocument: 'after' }
  );
  if (!updated) throw new HttpError(404, 'No student profile is linked to this account.');
  await writeAudit({ userId: req.user.id, action: 'PROFILE_UPDATE', entityType: 'student', entityId: updated._id, details: { fields: Object.keys(changes) } });
  res.json({ message: 'Profile updated.', profile: updated });
}));

module.exports = router;
