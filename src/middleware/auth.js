const jwt = require('jsonwebtoken');
const { ObjectId } = require('mongodb');
const { getDb } = require('../config/db');
const { HttpError, writeAudit } = require('../utils/helpers');

// authenticate: checks the JWT and loads the current user from the database on every request.
async function authenticate(req, res, next) {
  try {
    const [scheme, token] = (req.headers.authorization || '').split(' ');
    if (scheme !== 'Bearer' || !token) throw new HttpError(401, 'Authentication token is missing.');

    let payload;
    try {
      payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    } catch {
      throw new HttpError(401, 'Token is invalid or has expired.');
    }

    const db = getDb();
    if (!ObjectId.isValid(payload.sub)) throw new HttpError(401, 'Token is invalid or has expired.');
    const user = await db.collection('users').findOne(
      { _id: new ObjectId(payload.sub) },
      { projection: { passwordHash: 0 } }
    );
    // A deactivated account is rejected even if its token has not expired yet.
    if (!user || !user.isActive) throw new HttpError(401, 'Account is not active.');

    // The version in the token must match the account: changing the password or role, or deactivating the
    // account, raises the version and so cancels every token issued before.
    if ((payload.tv || 0) !== (user.tokenVersion || 0)) throw new HttpError(401, 'Your session is no longer valid. Please sign in again.');

    req.user = { id: user._id, role: user.role, email: user.email };
    if (user.role === 'student') {
      const student = await db.collection('students').findOne({ userId: user._id }, { projection: { _id: 1 } });
      req.user.studentId = student ? student._id : null;
    }
    if (user.role === 'company_supervisor') req.user.companyId = user.companyId || null;
    next();
  } catch (err) {
    next(err);
  }
}

// authorize: allows the request only if the user's role is in the list. Denied attempts are audited.
function authorize(...allowedRoles) {
  return (req, res, next) => {
    if (!allowedRoles.includes(req.user.role)) {
      writeAudit({
        userId: req.user.id, action: 'ACCESS_DENIED', entityType: 'endpoint', result: 'failure',
        details: { method: req.method, path: req.originalUrl, role: req.user.role }
      });
      return next(new HttpError(403, 'You do not have permission to perform this action.'));
    }
    next();
  };
}

module.exports = { authenticate, authorize };
