const { validationResult } = require('express-validator');

// Stops the request with 400 if any express-validator rule failed.
module.exports = function validate(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      error: 'Validation failed.',
      details: errors.array().map((e) => ({ field: e.path, message: e.msg }))
    });
  }
  next();
};
