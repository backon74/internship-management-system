const express = require('express');
const bcrypt = require('bcryptjs');
const { body, param, query } = require('express-validator');
const { getDb } = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { HttpError, asyncHandler, toId, writeAudit } = require('../utils/helpers');

const router = express.Router();
const STAFF_ROLES = ['administrator', 'coordinator', 'academic_supervisor', 'company_supervisor'];
const ROLES = ['administrator', 'student', 'coordinator', 'academic_supervisor', 'company_supervisor'];

// A company supervisor represents one company; nobody else has a company.
const companyRule = body('companyId').if(body('role').equals('company_supervisor')).isMongoId().withMessage('Choose the company this supervisor works for.');
async function companyFor(req) {
  if (req.body.role !== 'company_supervisor') return null;
  const companyId = toId(req.body.companyId);
  if (!(await getDb().collection('companies').findOne({ _id: companyId }, { projection: { _id: 1 } }))) throw new HttpError(400, 'Company does not exist.');
  return companyId;
}

router.use(authenticate);

// GET /api/users/supervisors?role=  (administrator, coordinator)
// Coordinators need the list of active supervisors to assign one when approving an application.
// Only names, emails and the company are returned.
router.get('/supervisors', authorize('administrator', 'coordinator'), [
  query('role').optional().isIn(['company_supervisor', 'academic_supervisor'])
], validate, asyncHandler(async (req, res) => {
  const role = req.query.role || 'company_supervisor';
  const data = await getDb().collection('users')
    .find({ role, isActive: true }, { projection: { fullName: 1, email: 1, role: 1, companyId: 1 } }).sort({ fullName: 1 }).toArray();
  res.json({ total: data.length, data });
}));

// Every route below is for administrators only.
router.use(authorize('administrator'));

// GET /api/users  (administrator) - passwordHash is never returned
router.get('/', [query('role').optional().isIn(ROLES)], validate, asyncHandler(async (req, res) => {
  const filter = req.query.role ? { role: req.query.role } : {};
  const users = await getDb().collection('users')
    .find(filter, { projection: { passwordHash: 0 } }).sort({ role: 1, fullName: 1 }).limit(200).toArray();
  res.json({ total: users.length, data: users });
}));

// POST /api/users  (administrator creates staff accounts)
router.post('/', [
  body('fullName').isString().trim().isLength({ min: 2, max: 100 }),
  body('email').isEmail().bail().toLowerCase(),
  body('password', 'Password must be 8-72 characters and include upper case, lower case and a number.')
    .isString().bail().isLength({ max: 72 }).bail().isStrongPassword({ minLength: 8, minSymbols: 0 }),
  body('role').isIn(STAFF_ROLES).withMessage(`Role must be one of: ${STAFF_ROLES.join(', ')}.`),
  companyRule
], validate, asyncHandler(async (req, res) => {
  const now = new Date();
  const companyId = await companyFor(req);
  const doc = {
    fullName: req.body.fullName, email: req.body.email,
    passwordHash: await bcrypt.hash(req.body.password, 12),
    role: req.body.role, isActive: true, tokenVersion: 0, createdAt: now, updatedAt: now,
    ...(companyId ? { companyId } : {})
  };
  try {
    const result = await getDb().collection('users').insertOne(doc);
    await writeAudit({ userId: req.user.id, action: 'USER_CREATE', entityType: 'user', entityId: result.insertedId, details: { role: doc.role } });
    res.status(201).json({ message: 'User created.', userId: result.insertedId });
  } catch (err) {
    if (err.code === 11000) throw new HttpError(409, 'An account with this email already exists.');
    throw err;
  }
}));

// PATCH /api/users/:id/status  (activate or deactivate an account)
router.patch('/:id/status', [
  param('id').isMongoId().withMessage('Invalid user id.'),
  body('isActive').isBoolean({ strict: true }).withMessage('isActive must be true or false.')
], validate, asyncHandler(async (req, res) => {
  const id = toId(req.params.id);
  if (id.equals(req.user.id)) throw new HttpError(400, 'You cannot change the status of your own account.');
  const user = await getDb().collection('users').findOneAndUpdate(
    { _id: id },
    // Deactivating also cancels the account's tokens, so they stay invalid if it is activated again later.
    { $set: { isActive: req.body.isActive, updatedAt: new Date() }, ...(req.body.isActive ? {} : { $inc: { tokenVersion: 1 } }) },
    { returnDocument: 'after', projection: { passwordHash: 0 } }
  );
  if (!user) throw new HttpError(404, 'User not found.');
  await writeAudit({ userId: req.user.id, action: req.body.isActive ? 'USER_ACTIVATE' : 'USER_DEACTIVATE', entityType: 'user', entityId: id });
  res.json({ message: `Account ${req.body.isActive ? 'activated' : 'deactivated'}.`, user });
}));

// PATCH /api/users/:id/role  (administrator) - staff accounts only: a student account is tied to a student profile
router.patch('/:id/role', [
  param('id').isMongoId().withMessage('Invalid user id.'),
  body('role').isIn(STAFF_ROLES).withMessage(`Role must be one of: ${STAFF_ROLES.join(', ')}.`),
  companyRule
], validate, asyncHandler(async (req, res) => {
  const db = getDb();
  const id = toId(req.params.id);
  if (id.equals(req.user.id)) throw new HttpError(400, 'You cannot change your own role.');
  const user = await db.collection('users').findOne({ _id: id }, { projection: { role: 1 } });
  if (!user) throw new HttpError(404, 'User not found.');
  if (user.role === 'student') throw new HttpError(400, 'The role of a student account cannot be changed.');
  const live = await db.collection('placements').findOne({
    $or: [{ supervisorId: id }, { academicSupervisorId: id }], status: { $in: ['scheduled', 'active'] }
  }, { projection: { _id: 1 } });
  if (live) throw new HttpError(409, 'This supervisor still has scheduled or active placements. Reassign them first.');

  const companyId = await companyFor(req);
  const updated = await db.collection('users').findOneAndUpdate(
    { _id: id, role: user.role },
    {
      $set: { role: req.body.role, updatedAt: new Date(), ...(companyId ? { companyId } : {}) },
      ...(companyId ? {} : { $unset: { companyId: '' } }),
      $inc: { tokenVersion: 1 }
    },
    { returnDocument: 'after', projection: { passwordHash: 0 } }
  );
  if (!updated) throw new HttpError(409, 'This account was changed by another administrator. Reload and try again.');
  await writeAudit({ userId: req.user.id, action: 'USER_ROLE_CHANGE', entityType: 'user', entityId: id, details: { from: user.role, to: req.body.role } });
  res.json({ message: 'Role changed.', user: updated });
}));

module.exports = router;
