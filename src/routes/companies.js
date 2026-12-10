const express = require('express');
const { body, param, query } = require('express-validator');
const { getDb } = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { HttpError, asyncHandler, toId, escapeRegex, pick, writeAudit } = require('../utils/helpers');

const router = express.Router();
const FIELDS = ['companyName', 'industry', 'contactEmail', 'phone', 'description', 'address'];

router.use(authenticate);

// GET /api/companies/mine  (company supervisor) - the company linked to the account.
router.get('/mine', authorize('company_supervisor'), asyncHandler(async (req, res) => {
  if (!req.user.companyId) throw new HttpError(404, 'Your account is not linked to a company.');
  const company = await getDb().collection('companies').findOne({ _id: req.user.companyId });
  if (!company) throw new HttpError(404, 'Company not found.');
  res.json(company);
}));

// GET /api/companies?search=  - staff see every company, other roles see verified companies only.
// Uses index { companyName: 1 } for the sort.
router.get('/', [query('search').optional().isString().trim().isLength({ max: 50 })], validate, asyncHandler(async (req, res) => {
  const filter = ['administrator', 'coordinator'].includes(req.user.role) ? {} : { isVerified: true };
  if (req.query.search) filter.companyName = { $regex: escapeRegex(req.query.search), $options: 'i' };

  const data = await getDb().collection('companies').aggregate([
    { $match: filter },
    { $sort: { companyName: 1 } },
    // Number of opportunities each company has published (one-to-many relationship).
    { $lookup: { from: 'internship_opportunities', localField: '_id', foreignField: 'companyId', as: 'opps', pipeline: [{ $project: { status: 1 } }] } },
    { $set: {
      opportunityCount: { $size: '$opps' },
      openCount: { $size: { $filter: { input: '$opps', cond: { $eq: ['$$this.status', 'open'] } } } }
    } },
    { $project: { opps: 0 } },
    { $limit: 100 }
  ]).toArray();
  res.json({ total: data.length, data });
}));

const companyRules = (optional) => {
  const f = (chain) => (optional ? chain.optional() : chain);
  return [
    f(body('companyName')).isString().trim().isLength({ min: 2, max: 120 }),
    f(body('industry')).isString().trim().isLength({ min: 2, max: 60 }),
    f(body('contactEmail')).isEmail().withMessage('A valid contact email is required.').bail().toLowerCase(),
    body('phone').optional().isString().trim().matches(/^\+?[0-9 ]{7,20}$/).withMessage('Phone must be 7-20 digits.'),
    body('description').optional().isString().trim().isLength({ max: 2000 }),
    body('address').optional().isObject(),
    body('address.city').optional().isString().trim().isLength({ max: 60 }),
    body('address.country').optional().isString().trim().isLength({ max: 60 }),
    body('address.street').optional().isString().trim().isLength({ max: 120 })
  ];
};
const cleanAddress = (doc) => {
  if (doc.address) doc.address = pick(doc.address, ['street', 'city', 'country']);
  return doc;
};

// POST /api/companies  (administrator, coordinator) - new companies start unverified
router.post('/', authorize('administrator', 'coordinator'), companyRules(false), validate, asyncHandler(async (req, res) => {
  const doc = { ...cleanAddress(pick(req.body, FIELDS)), isVerified: false, createdAt: new Date() };
  const result = await getDb().collection('companies').insertOne(doc);
  await writeAudit({ userId: req.user.id, action: 'COMPANY_CREATE', entityType: 'company', entityId: result.insertedId });
  res.status(201).json({ message: 'Company created. An administrator must verify it before it can publish opportunities.', company: { _id: result.insertedId, ...doc } });
}));

// PATCH /api/companies/:id  (administrator, coordinator) - only an administrator may change isVerified
router.patch('/:id', authorize('administrator', 'coordinator'), [
  param('id').isMongoId().withMessage('Invalid company id.'),
  ...companyRules(true),
  body('isVerified').optional().isBoolean({ strict: true }).withMessage('isVerified must be true or false.')
], validate, asyncHandler(async (req, res) => {
  const changes = cleanAddress(pick(req.body, FIELDS));
  if (req.body.isVerified !== undefined) {
    if (req.user.role !== 'administrator') throw new HttpError(403, 'Only an administrator can verify a company.');
    changes.isVerified = req.body.isVerified;
  }
  if (Object.keys(changes).length === 0) throw new HttpError(400, `Provide at least one of: ${[...FIELDS, 'isVerified'].join(', ')}.`);

  const updated = await getDb().collection('companies').findOneAndUpdate(
    { _id: toId(req.params.id) }, { $set: { ...changes, updatedAt: new Date() } }, { returnDocument: 'after' }
  );
  if (!updated) throw new HttpError(404, 'Company not found.');
  const action = changes.isVerified === undefined ? 'COMPANY_UPDATE' : (changes.isVerified ? 'COMPANY_VERIFY' : 'COMPANY_UNVERIFY');
  await writeAudit({ userId: req.user.id, action, entityType: 'company', entityId: updated._id, details: { fields: Object.keys(changes) } });
  res.json({ message: 'Company updated.', company: updated });
}));

module.exports = router;
