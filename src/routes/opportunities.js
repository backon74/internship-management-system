const express = require('express');
const { body, param, query } = require('express-validator');
const { getDb } = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { HttpError, asyncHandler, toId, escapeRegex, pick, writeAudit } = require('../utils/helpers');

const router = express.Router();
const STAFF = ['administrator', 'coordinator'];
const POSTERS = [...STAFF, 'company_supervisor'];

// Company supervisors may only manage opportunities of the company linked to their account.
function ownerFilter(req) {
  if (req.user.role !== 'company_supervisor') return {};
  if (!req.user.companyId) throw new HttpError(403, 'Your account is not linked to a company.');
  return { companyId: req.user.companyId };
}
const STATUSES = ['draft', 'open', 'closed', 'filled'];
const UPDATABLE = ['title', 'description', 'requiredSkills', 'location', 'durationWeeks', 'applicationDeadline', 'availablePositions', 'status'];

router.use(authenticate);

// GET /api/opportunities?scope=company  (company supervisor) - every posting of the user's own company,
// any status, with the number of applications per posting.
router.get('/', (req, res, next) => (req.query.scope === 'company' ? next() : next('route')), [
  query('status').optional().isIn(STATUSES)
], validate, authorize('company_supervisor'), asyncHandler(async (req, res) => {
  const filter = ownerFilter(req);
  if (req.query.status) filter.status = req.query.status;
  const data = await getDb().collection('internship_opportunities').aggregate([
    { $match: filter },
    { $sort: { createdAt: -1 } },
    { $lookup: {
      from: 'applications', localField: '_id', foreignField: 'opportunityId', as: 'apps',
      pipeline: [{ $group: { _id: '$status', n: { $sum: 1 } } }]
    } },
    { $set: { applicationCounts: { $arrayToObject: { $map: { input: '$apps', in: { k: '$$this._id', v: '$$this.n' } } } } } },
    { $unset: 'apps' }
  ]).toArray();
  res.json({ total: data.length, data });
}));

// GET /api/opportunities?search=&status=&page=&limit=
router.get('/', [
  query('status').optional().isIn(STATUSES).withMessage(`Status must be one of: ${STATUSES.join(', ')}.`),
  query('search').optional().isString().trim().isLength({ max: 50 }),
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 50 }).toInt()
], validate, asyncHandler(async (req, res) => {
  const page = req.query.page || 1;
  const limit = req.query.limit || 10;
  const filter = {};

  // Students and company supervisors only see open opportunities that are still before the deadline.
  if (['student', 'company_supervisor', 'academic_supervisor'].includes(req.user.role)) {
    filter.status = 'open';
    filter.applicationDeadline = { $gte: new Date() };
  } else if (req.query.status) {
    filter.status = req.query.status;
  }
  if (req.query.search) filter.title = { $regex: escapeRegex(req.query.search), $options: 'i' };

  const col = getDb().collection('internship_opportunities');
  const [total, data] = await Promise.all([
    col.countDocuments(filter),
    col.find(filter).sort({ applicationDeadline: 1 }).skip((page - 1) * limit).limit(limit).toArray()
  ]);
  res.json({ page, limit, total, data });
}));

// GET /api/opportunities/:id
router.get('/:id', [param('id').isMongoId().withMessage('Invalid opportunity id.')], validate, asyncHandler(async (req, res) => {
  const opportunity = await getDb().collection('internship_opportunities').findOne({ _id: toId(req.params.id) });
  if (!opportunity) throw new HttpError(404, 'Opportunity not found.');
  res.json(opportunity);
}));

const opportunityRules = (optional) => {
  const f = (chain) => (optional ? chain.optional() : chain);
  return [
    f(body('title')).isString().trim().isLength({ min: 3, max: 120 }),
    f(body('description')).isString().trim().isLength({ min: 10, max: 3000 }),
    body('requiredSkills').optional().isArray({ max: 20 }),
    body('requiredSkills.*').isString().trim().isLength({ min: 1, max: 50 }),
    f(body('location')).isString().trim().isLength({ min: 2, max: 100 }),
    f(body('durationWeeks')).isInt({ min: 1, max: 52 }).toInt(),
    f(body('applicationDeadline')).isISO8601().withMessage('applicationDeadline must be a date (YYYY-MM-DD).').toDate(),
    f(body('availablePositions')).isInt({ min: 0, max: 100 }).toInt(),
    body('status').optional().isIn(STATUSES)
  ];
};

// POST /api/opportunities  (administrator, coordinator, company supervisor)
// A company supervisor always posts for their own company: any companyId in the body is ignored.
router.post('/', authorize(...POSTERS), [
  body('companyId').custom((v, { req }) => req.user.role === 'company_supervisor' || /^[a-f0-9]{24}$/i.test(String(v)))
    .withMessage('Invalid company id.'),
  ...opportunityRules(false)
], validate, asyncHandler(async (req, res) => {
  const db = getDb();
  const companyId = req.user.role === 'company_supervisor' ? ownerFilter(req).companyId : toId(req.body.companyId);
  const company = await db.collection('companies').findOne({ _id: companyId, isVerified: true });
  if (!company) throw new HttpError(400, 'Company does not exist or is not verified.');

  const doc = {
    companyId,
    ...pick(req.body, UPDATABLE),
    requiredSkills: req.body.requiredSkills || [],
    status: req.body.status || 'draft',
    createdAt: new Date()
  };
  const result = await db.collection('internship_opportunities').insertOne(doc);
  await writeAudit({ userId: req.user.id, action: 'OPPORTUNITY_CREATE', entityType: 'internship_opportunity', entityId: result.insertedId });
  res.status(201).json({ message: 'Opportunity created.', opportunity: { _id: result.insertedId, ...doc } });
}));

// PATCH /api/opportunities/:id  (administrator, coordinator, own-company supervisor) - only allow-listed fields are updated
router.patch('/:id', authorize(...POSTERS), [
  param('id').isMongoId().withMessage('Invalid opportunity id.'),
  ...opportunityRules(true)
], validate, asyncHandler(async (req, res) => {
  const changes = pick(req.body, UPDATABLE);
  if (Object.keys(changes).length === 0) throw new HttpError(400, `Provide at least one of: ${UPDATABLE.join(', ')}.`);
  const updated = await getDb().collection('internship_opportunities').findOneAndUpdate(
    { _id: toId(req.params.id), ...ownerFilter(req) },
    { $set: { ...changes, updatedAt: new Date() } },
    { returnDocument: 'after' }
  );
  if (!updated) throw new HttpError(404, 'Opportunity not found.');
  await writeAudit({ userId: req.user.id, action: 'OPPORTUNITY_UPDATE', entityType: 'internship_opportunity', entityId: updated._id, details: { fields: Object.keys(changes) } });
  res.json({ message: 'Opportunity updated.', opportunity: updated });
}));

// DELETE /api/opportunities/:id  (administrator, coordinator, own-company supervisor)
// Drafts are permanently deleted. Published opportunities are archived (status = closed) to keep history.
router.delete('/:id', authorize(...POSTERS), [
  param('id').isMongoId().withMessage('Invalid opportunity id.')
], validate, asyncHandler(async (req, res) => {
  const col = getDb().collection('internship_opportunities');
  const id = toId(req.params.id);
  const opportunity = await col.findOne({ _id: id, ...ownerFilter(req) });
  if (!opportunity) throw new HttpError(404, 'Opportunity not found.');

  if (opportunity.status === 'draft') {
    await col.deleteOne({ _id: id, status: 'draft' });
    await writeAudit({ userId: req.user.id, action: 'OPPORTUNITY_DELETE', entityType: 'internship_opportunity', entityId: id });
    return res.json({ message: 'Draft opportunity permanently deleted.' });
  }
  await col.updateOne({ _id: id }, { $set: { status: 'closed', updatedAt: new Date() } });
  await writeAudit({ userId: req.user.id, action: 'OPPORTUNITY_ARCHIVE', entityType: 'internship_opportunity', entityId: id });
  res.json({ message: 'Opportunity is published, so it was archived (status set to closed) instead of being deleted.' });
}));

module.exports = router;
