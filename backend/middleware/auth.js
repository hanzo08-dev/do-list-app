const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { queryOne } = require('../db/database');

function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

  if (!token) {
    return res.status(401).json({
      error: 'Authentication required. Please sign in.'
    });
  }

  try {
    const payload = jwt.verify(token, env.jwtSecret);
    const user = queryOne('SELECT id, name, email, created_at FROM users WHERE id = ?', [payload.sub]);
    if (!user) {
      return res.status(401).json({
        error: 'Session is no longer valid. Please sign in again.'
      });
    }
    req.user = user;
    return next();
  } catch (err) {
    return res.status(401).json({
      error: 'Your session expired or is invalid. Please sign in again.'
    });
  }
}

module.exports = { authenticateToken };
