const express = require('express');
const bcrypt = require('bcryptjs');
const { body, param, query } = require('express-validator');
const { getDb } = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { HttpError, asyncHandler, toId, writeAudit } = require('../utils/helpers');

const router = express.Router();
const ROLES = ['administrator', 'student', 'coordinator', 'academic_supervisor', 'company_supervisor'];

router.use(authenticate);

// GET /api/users/supervisors?role=  (administrator, coordinator)
// Coordinators need the list of active supervisors to assign one when approving an application.
// Only names and emails are returned.
router.get('/supervisors', authorize('administrator', 'coordinator'), [
  query('role').optional().isIn(['company_supervisor', 'academic_supervisor'])
], validate, asyncHandler(async (req, res) => {
  const role = req.query.role || 'company_supervisor';
  const data = await getDb().collection('users')
    .find({ role, isActive: true }, { projection: { fullName: 1, email: 1, role: 1 } }).sort({ fullName: 1 }).toArray();
  res.json({ total: data.length, data });
}));

// Every route below is for administrators only.
router.use(authorize('administrator'));

// GET /api/users  (administrator) - passwordHash is never returned
router.get('/', [query('role').optional().isIn(ROLES)], validate, asyncHandler(async (req, res) => {
  const filter = req.query.role ? { role: req.query.role } : {};
  const users = await getDb().collection('users')
    .find(filter, { projection: { passwordHash: 0 } }).sort({ createdAt: -1 }).limit(100).toArray();
  res.json({ total: users.length, data: users });
}));

// POST /api/users  (administrator creates staff accounts)
router.post('/', [
  body('fullName').isString().trim().isLength({ min: 2, max: 100 }),
  body('email').isEmail().bail().toLowerCase(),
  body('password').isStrongPassword({ minLength: 8, minSymbols: 0 }),
  body('role').isIn(['administrator', 'coordinator', 'academic_supervisor', 'company_supervisor'])
    .withMessage('Role must be administrator, coordinator, academic_supervisor or company_supervisor.')
], validate, asyncHandler(async (req, res) => {
  const now = new Date();
  const doc = {
    fullName: req.body.fullName, email: req.body.email,
    passwordHash: await bcrypt.hash(req.body.password, 12),
    role: req.body.role, isActive: true, createdAt: now, updatedAt: now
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
    { $set: { isActive: req.body.isActive, updatedAt: new Date() } },
    { returnDocument: 'after', projection: { passwordHash: 0 } }
  );
  if (!user) throw new HttpError(404, 'User not found.');
  await writeAudit({ userId: req.user.id, action: req.body.isActive ? 'USER_ACTIVATE' : 'USER_DEACTIVATE', entityType: 'user', entityId: id });
  res.json({ message: `Account ${req.body.isActive ? 'activated' : 'deactivated'}.`, user });
}));

module.exports = router;
