const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const { body } = require('express-validator');
const { getDb, client } = require('../config/db');
const { authenticate } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { HttpError, asyncHandler, writeAudit } = require('../utils/helpers');

const router = express.Router();

// Brute-force protection, counting only wrong passwords (401) in the last 15 minutes:
//   - 5 per account and IP address, so an attacker cannot guess one password and a user who forgets
//     theirs does not lock out everyone else on the same network;
//   - 100 per IP address in total, so an attacker cannot try one password on many accounts.
const limiter = (limit, keyGenerator) => rateLimit({
  windowMs: 15 * 60 * 1000,
  limit,
  ...(keyGenerator ? { keyGenerator } : {}),
  skipSuccessfulRequests: true,
  requestWasSuccessful: (req, res) => res.statusCode !== 401,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many failed login attempts. Please try again in 15 minutes.' }
});
const loginLimiters = [
  limiter(Number(process.env.LOGIN_MAX_ATTEMPTS_IP || 100)),
  limiter(Number(process.env.LOGIN_MAX_ATTEMPTS || 5), (req) => `${req.ip}|${String(req.body && req.body.email).toLowerCase().trim()}`)
];

// Compared against when the email does not exist, so both cases take the same time (see POST /login).
const DUMMY_HASH = bcrypt.hashSync('no account has this password', 12);
const strongPassword = (field) => body(field, 'Password must be 8-72 characters and include upper case, lower case and a number.')
  .isString().bail().isLength({ max: 72 }).bail().isStrongPassword({ minLength: 8, minSymbols: 0 });

// POST /api/auth/register  (public: creates a student account and student profile together)
router.post('/register', [
  body('fullName').isString().trim().isLength({ min: 2, max: 100 }).withMessage('Full name must be 2-100 characters.'),
  body('email').isEmail().withMessage('A valid email is required.').bail().toLowerCase(),
  strongPassword('password'),
  body('studentNumber').isString().trim().matches(/^[A-Z0-9]{4,20}$/).withMessage('Student number must be 4-20 capital letters or digits.'),
  body('major').isString().trim().isLength({ min: 2, max: 100 }).withMessage('Major must be 2-100 characters.'),
  body('academicYear').isIn(['Year 1', 'Year 2', 'Year 3', 'Year 4']),
  body('skills').optional().isArray({ max: 20 }),
  body('skills.*').isString().trim().isLength({ min: 1, max: 50 })
], validate, asyncHandler(async (req, res) => {
  const db = getDb();
  const now = new Date();
  const passwordHash = await bcrypt.hash(req.body.password, 12);
  const session = client.startSession();
  let userId;
  try {
    // The user account and the student profile are created in one transaction: both or neither.
    await session.withTransaction(async () => {
      const userResult = await db.collection('users').insertOne({
        fullName: req.body.fullName, email: req.body.email, passwordHash,
        role: 'student', isActive: true, tokenVersion: 0, createdAt: now, updatedAt: now
      }, { session });
      userId = userResult.insertedId;
      await db.collection('students').insertOne({
        userId, studentNumber: req.body.studentNumber, major: req.body.major,
        academicYear: req.body.academicYear, skills: req.body.skills || []
      }, { session });
      await writeAudit({ userId, action: 'REGISTER', entityType: 'user', entityId: userId }, session);
    });
  } catch (err) {
    if (err.code === 11000) throw new HttpError(409, 'An account with this email or student number already exists.');
    throw err;
  } finally {
    await session.endSession();
  }
  // The role is always "student" here, even if the request body tries to send another role.
  res.status(201).json({ message: 'Student account created.', userId, role: 'student' });
}));

// POST /api/auth/login
router.post('/login', loginLimiters, [
  body('email').isEmail().withMessage('A valid email is required.'),
  body('password').isString().withMessage('Password must be text.').bail().notEmpty()
], validate, asyncHandler(async (req, res) => {
  const db = getDb();
  const email = String(req.body.email).toLowerCase();
  const user = await db.collection('users').findOne({ email });

  // bcrypt runs even when the email is unknown. Otherwise the answer would come back about 100 times faster,
  // and an attacker could find out which emails are registered by timing the response.
  const matches = await bcrypt.compare(req.body.password, user ? user.passwordHash : DUMMY_HASH);
  const passwordOk = Boolean(user) && matches;
  if (!passwordOk) {
    await writeAudit({
      userId: user ? user._id : null, action: 'LOGIN_FAILED', entityType: 'user', entityId: user ? user._id : null,
      result: 'failure', details: user ? {} : { reason: 'unknown email' }
    });
    throw new HttpError(401, 'Invalid email or password.');
  }
  if (!user.isActive) {
    await writeAudit({ userId: user._id, action: 'LOGIN_BLOCKED_INACTIVE', entityType: 'user', entityId: user._id, result: 'failure' });
    throw new HttpError(403, 'This account has been deactivated. Contact the administrator.');
  }

  const expiresIn = process.env.JWT_EXPIRES_IN || '1h';
  const token = jwt.sign({ sub: user._id.toHexString(), role: user.role, tv: user.tokenVersion || 0 }, process.env.JWT_SECRET, { expiresIn, algorithm: 'HS256' });
  await writeAudit({ userId: user._id, action: 'LOGIN_SUCCESS', entityType: 'user', entityId: user._id });
  res.json({ token, expiresIn, user: { id: user._id, fullName: user.fullName, email: user.email, role: user.role } });
}));

// PATCH /api/auth/password  (any logged-in user) - changes the password and cancels every earlier token
router.patch('/password', authenticate, [
  body('currentPassword').isString().bail().notEmpty().withMessage('Enter your current password.'),
  strongPassword('newPassword')
], validate, asyncHandler(async (req, res) => {
  const users = getDb().collection('users');
  const user = await users.findOne({ _id: req.user.id });
  // 400 rather than 401: the session itself is fine, so the interface must not sign the user out.
  if (!(await bcrypt.compare(req.body.currentPassword, user.passwordHash))) {
    await writeAudit({ userId: user._id, action: 'PASSWORD_CHANGE', entityType: 'user', entityId: user._id, result: 'failure' });
    throw new HttpError(400, 'The current password is not correct.');
  }
  if (req.body.currentPassword === req.body.newPassword) throw new HttpError(400, 'The new password must be different from the current one.');
  await users.updateOne({ _id: user._id }, {
    $set: { passwordHash: await bcrypt.hash(req.body.newPassword, 12), updatedAt: new Date() }, $inc: { tokenVersion: 1 }
  });
  await writeAudit({ userId: user._id, action: 'PASSWORD_CHANGE', entityType: 'user', entityId: user._id });
  res.json({ message: 'Password changed. Please sign in again.' });
}));

module.exports = router;
