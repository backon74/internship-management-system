const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const { body } = require('express-validator');
const { getDb, client } = require('../config/db');
const validate = require('../middleware/validate');
const { HttpError, asyncHandler, writeAudit } = require('../utils/helpers');

const router = express.Router();

// Brute-force protection: 5 wrong-password attempts per 15 minutes per IP address.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.LOGIN_MAX_ATTEMPTS || 5),
  skipSuccessfulRequests: true,
  requestWasSuccessful: (req, res) => res.statusCode !== 401, // only wrong passwords (401) count
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many failed login attempts. Please try again in 15 minutes.' }
});

// POST /api/auth/register  (public: creates a student account and student profile together)
router.post('/register', [
  body('fullName').isString().trim().isLength({ min: 2, max: 100 }).withMessage('Full name must be 2-100 characters.'),
  body('email').isEmail().withMessage('A valid email is required.').bail().toLowerCase(),
  body('password').isStrongPassword({ minLength: 8, minSymbols: 0 })
    .withMessage('Password must be at least 8 characters and include upper case, lower case and a number.'),
  body('studentNumber').isString().trim().matches(/^[A-Z0-9]{4,20}$/).withMessage('Student number must be 4-20 capital letters or digits.'),
  body('major').isString().trim().isLength({ min: 2, max: 100 }),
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
        role: 'student', isActive: true, createdAt: now, updatedAt: now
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
router.post('/login', loginLimiter, [
  body('email').isEmail().withMessage('A valid email is required.'),
  body('password').isString().withMessage('Password must be text.').bail().notEmpty()
], validate, asyncHandler(async (req, res) => {
  const db = getDb();
  const email = String(req.body.email).toLowerCase();
  const user = await db.collection('users').findOne({ email });

  let passwordOk = false;
  if (user) {
    try { passwordOk = await bcrypt.compare(req.body.password, user.passwordHash); } catch { passwordOk = false; }
  }
  if (!passwordOk) {
    if (user) await writeAudit({ userId: user._id, action: 'LOGIN_FAILED', entityType: 'user', entityId: user._id, result: 'failure' });
    throw new HttpError(401, 'Invalid email or password.');
  }
  if (!user.isActive) {
    await writeAudit({ userId: user._id, action: 'LOGIN_BLOCKED_INACTIVE', entityType: 'user', entityId: user._id, result: 'failure' });
    throw new HttpError(403, 'This account has been deactivated. Contact the administrator.');
  }

  const expiresIn = process.env.JWT_EXPIRES_IN || '1h';
  const token = jwt.sign({ sub: user._id.toHexString(), role: user.role }, process.env.JWT_SECRET, { expiresIn, algorithm: 'HS256' });
  await writeAudit({ userId: user._id, action: 'LOGIN_SUCCESS', entityType: 'user', entityId: user._id });
  res.json({ token, expiresIn, user: { id: user._id, fullName: user.fullName, email: user.email, role: user.role } });
}));

module.exports = router;
