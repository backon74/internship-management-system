const express = require('express');
const { body, param, query } = require('express-validator');
const { getDb, client } = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { HttpError, asyncHandler, toId, writeAudit } = require('../utils/helpers');
const { studentLookup, opportunityLookup } = require('../utils/lookups');

const router = express.Router();
const STATUSES = ['pending', 'under_review', 'approved', 'rejected', 'withdrawn'];

router.use(authenticate);

// POST /api/applications  (student) - studentId always comes from the token, never from the body
router.post('/', authorize('student'), [
  body('opportunityId').isMongoId().withMessage('Invalid opportunity id.'),
  body('coverLetter').optional().isString().trim().isLength({ max: 2000 }),
  body('documents').optional().isArray({ max: 5 }),
  body('documents.*.fileName').matches(/^[\w\-. ]{1,100}\.(pdf|docx)$/i).withMessage('Only .pdf or .docx file names are allowed.'),
  body('documents.*.contentType').isIn(['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
], validate, asyncHandler(async (req, res) => {
  const db = getDb();
  if (!req.user.studentId) throw new HttpError(403, 'No student profile is linked to this account.');

  // Referential and business-rule checks (MongoDB has no foreign keys).
  const opportunityId = toId(req.body.opportunityId);
  const opportunity = await db.collection('internship_opportunities').findOne({ _id: opportunityId });
  if (!opportunity) throw new HttpError(404, 'Opportunity not found.');
  if (opportunity.status !== 'open' || opportunity.applicationDeadline < new Date() || opportunity.availablePositions < 1) {
    throw new HttpError(400, 'This opportunity is not open for applications.');
  }

  const now = new Date();
  const doc = {
    studentId: req.user.studentId, opportunityId, applicationDate: now, status: 'pending',
    coverLetter: req.body.coverLetter || '',
    documents: (req.body.documents || []).map((d) => ({
      fileName: d.fileName, contentType: d.contentType,
      storageKey: `uploads/${req.user.studentId}/${d.fileName}`, uploadedAt: now
    })),
    reviewedBy: null, reviewDate: null, version: 1
  };
  try {
    const result = await db.collection('applications').insertOne(doc);
    await writeAudit({ userId: req.user.id, action: 'APPLICATION_SUBMIT', entityType: 'application', entityId: result.insertedId });
    res.status(201).json({ message: 'Application submitted.', application: { _id: result.insertedId, ...doc } });
  } catch (err) {
    // The unique index { studentId, opportunityId } blocks duplicates, even for simultaneous requests.
    if (err.code === 11000) throw new HttpError(409, 'You have already applied for this opportunity.');
    throw err;
  }
}));

// GET /api/applications/my  (student) - own applications only
router.get('/my', authorize('student'), [query('status').optional().isIn(STATUSES)], validate, asyncHandler(async (req, res) => {
  const filter = { studentId: req.user.studentId };
  if (req.query.status) filter.status = req.query.status;
  // Uses index { studentId: 1, status: 1 }; the lookup adds the opportunity title and company name.
  const data = await getDb().collection('applications').aggregate([
    { $match: filter }, { $sort: { applicationDate: -1 } }, ...opportunityLookup()
  ]).toArray();
  res.json({ total: data.length, data });
}));

// GET /api/applications  (administrator, coordinator)
router.get('/', authorize('administrator', 'coordinator'), [
  query('status').optional().isIn(STATUSES).withMessage(`Status must be one of: ${STATUSES.join(', ')}.`),
  query('opportunityId').optional().isMongoId(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt()
], validate, asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  if (req.query.opportunityId) filter.opportunityId = toId(req.query.opportunityId);
  const data = await getDb().collection('applications').aggregate([
    { $match: filter }, { $sort: { applicationDate: -1 } }, { $limit: req.query.limit || 50 },
    ...studentLookup(), ...opportunityLookup()
  ]).toArray();
  res.json({ total: data.length, data });
}));

// GET /api/applications/:id  (owner student, coordinator, administrator)
router.get('/:id', authorize('student', 'coordinator', 'administrator'), [
  param('id').isMongoId().withMessage('Invalid application id.')
], validate, asyncHandler(async (req, res) => {
  const application = await getDb().collection('applications').findOne({ _id: toId(req.params.id) });
  // Ownership check: a student gets 404 for someone else's application, so its existence is not revealed.
  if (!application || (req.user.role === 'student' && !application.studentId.equals(req.user.studentId))) {
    throw new HttpError(404, 'Application not found.');
  }
  res.json(application);
}));

// PATCH /api/applications/:id/status  (coordinator, administrator) - optimistic concurrency with "version"
router.patch('/:id/status', authorize('coordinator', 'administrator'), [
  param('id').isMongoId().withMessage('Invalid application id.'),
  body('status').isIn(['under_review', 'rejected']).withMessage('Status must be under_review or rejected. Use the approve endpoint to approve.'),
  body('version').isInt({ min: 1 }).withMessage('version (the number you last read) is required.').toInt()
], validate, asyncHandler(async (req, res) => {
  const col = getDb().collection('applications');
  const id = toId(req.params.id);
  const updated = await col.findOneAndUpdate(
    { _id: id, version: req.body.version, status: { $in: ['pending', 'under_review'] } },
    { $set: { status: req.body.status, reviewedBy: req.user.id, reviewDate: new Date() }, $inc: { version: 1 } },
    { returnDocument: 'after' }
  );
  if (!updated) {
    const current = await col.findOne({ _id: id }, { projection: { version: 1, status: 1 } });
    if (!current) throw new HttpError(404, 'Application not found.');
    if (current.version !== req.body.version) {
      throw new HttpError(409, `Conflict: this application was changed by another user (current version is ${current.version}). Reload it and try again.`);
    }
    throw new HttpError(409, `An application with status "${current.status}" cannot be changed.`);
  }
  await writeAudit({ userId: req.user.id, action: 'APPLICATION_STATUS_CHANGE', entityType: 'application', entityId: id, details: { status: req.body.status, version: updated.version } });
  res.json({ message: 'Application status updated.', application: updated });
}));

// POST /api/applications/:id/approve  (coordinator, administrator)
// Multi-document ACID transaction: approve application + decrement positions + create placement + audit log.
router.post('/:id/approve', authorize('coordinator', 'administrator'), [
  param('id').isMongoId().withMessage('Invalid application id.'),
  body('version').isInt({ min: 1 }).withMessage('version (the number you last read) is required.').toInt(),
  body('supervisorId').isMongoId().withMessage('Invalid company supervisor id.'),
  body('academicSupervisorId').isMongoId().withMessage('Invalid academic supervisor id.'),
  body('startDate').isISO8601().withMessage('startDate must be a date (YYYY-MM-DD).').toDate()
    .custom((start) => start >= new Date(new Date().setUTCHours(0, 0, 0, 0))).withMessage('startDate cannot be in the past.'),
  body('endDate').isISO8601().withMessage('endDate must be a date (YYYY-MM-DD).').toDate()
    .custom((end, { req }) => end > req.body.startDate).withMessage('endDate must be after startDate.')
], validate, asyncHandler(async (req, res) => {
  const db = getDb();
  const applicationId = toId(req.params.id);
  const supervisorId = toId(req.body.supervisorId);
  const academicSupervisorId = toId(req.body.academicSupervisorId);
  const [supervisor, academic] = await Promise.all([
    db.collection('users').findOne({ _id: supervisorId, role: 'company_supervisor', isActive: true }),
    db.collection('users').findOne({ _id: academicSupervisorId, role: 'academic_supervisor', isActive: true })
  ]);
  if (!supervisor) throw new HttpError(400, 'supervisorId must belong to an active company supervisor.');
  if (!academic) throw new HttpError(400, 'academicSupervisorId must belong to an active academic supervisor.');

  const session = client.startSession();
  let placementId;
  let opportunityAfter;
  try {
    await session.withTransaction(async () => {
      // Step 1: approve the application, only if it is still at the version the coordinator read.
      const application = await db.collection('applications').findOneAndUpdate(
        { _id: applicationId, version: req.body.version, status: { $in: ['pending', 'under_review'] } },
        { $set: { status: 'approved', reviewedBy: req.user.id, reviewDate: new Date() }, $inc: { version: 1 } },
        { session, returnDocument: 'after' }
      );
      if (!application) throw new HttpError(409, 'Application was changed by another user or is no longer pending. Transaction aborted.');

      // Step 2: take one position, only if at least one is left (can never go below zero).
      opportunityAfter = await db.collection('internship_opportunities').findOneAndUpdate(
        { _id: application.opportunityId, status: 'open', availablePositions: { $gt: 0 } },
        { $inc: { availablePositions: -1, version: 1 } },
        { session, returnDocument: 'after' }
      );
      if (!opportunityAfter) throw new HttpError(409, 'No positions left for this opportunity. Transaction aborted, no changes were saved.');
      if (opportunityAfter.availablePositions === 0) {
        await db.collection('internship_opportunities').updateOne({ _id: opportunityAfter._id }, { $set: { status: 'filled' } }, { session });
        opportunityAfter.status = 'filled';
      }

      // The supervisor must work for the company that offers the internship.
      if (!supervisor.companyId || !supervisor.companyId.equals(opportunityAfter.companyId)) {
        throw new HttpError(400, 'The company supervisor does not work for this company. Transaction aborted.');
      }

      // Step 3: create the placement, unless the student already has one. This check gives a clear message; the
      // partial unique index uq_placements_student_live guarantees it when two approvals run at the same moment.
      const other = await db.collection('placements').findOne(
        { studentId: application.studentId, status: { $in: ['scheduled', 'active'] } }, { session, projection: { _id: 1 } }
      );
      if (other) throw new HttpError(409, 'This student already has a scheduled or active placement. Transaction aborted, no changes were saved.');
      const placement = await db.collection('placements').insertOne({
        applicationId, studentId: application.studentId, companyId: opportunityAfter.companyId, supervisorId, academicSupervisorId,
        startDate: req.body.startDate, endDate: req.body.endDate, status: 'scheduled', createdAt: new Date()
      }, { session });
      placementId = placement.insertedId;

      // Step 4: audit log inside the same transaction.
      await writeAudit({ userId: req.user.id, action: 'APPLICATION_APPROVE', entityType: 'application', entityId: applicationId, details: { placementId } }, session);
    }, {
      readConcern: { level: 'snapshot' },
      writeConcern: { w: 'majority' },
      readPreference: 'primary'
    });
  } catch (err) {
    if (err.code === 11000) throw new HttpError(409, 'This student already has a placement. Transaction aborted, no changes were saved.');
    throw err;
  } finally {
    await session.endSession();
  }

  res.status(201).json({
    message: 'Application approved and placement created in one transaction.',
    placementId,
    opportunity: { _id: opportunityAfter._id, availablePositions: opportunityAfter.availablePositions, status: opportunityAfter.status }
  });
}));

// PATCH /api/applications/:id/withdraw  (owner student) - soft delete, the record is kept
router.patch('/:id/withdraw', authorize('student'), [
  param('id').isMongoId().withMessage('Invalid application id.')
], validate, asyncHandler(async (req, res) => {
  const col = getDb().collection('applications');
  const id = toId(req.params.id);
  const updated = await col.findOneAndUpdate(
    { _id: id, studentId: req.user.studentId, status: { $in: ['pending', 'under_review'] } },
    { $set: { status: 'withdrawn' }, $inc: { version: 1 } },
    { returnDocument: 'after' }
  );
  if (!updated) {
    const current = await col.findOne({ _id: id, studentId: req.user.studentId });
    if (!current) throw new HttpError(404, 'Application not found.');
    throw new HttpError(409, `An application with status "${current.status}" cannot be withdrawn.`);
  }
  await writeAudit({ userId: req.user.id, action: 'APPLICATION_WITHDRAW', entityType: 'application', entityId: id });
  res.json({ message: 'Application withdrawn.', application: updated });
}));

module.exports = router;
