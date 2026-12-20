const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { queryOne, run, transaction } = require('../db/database');
const { authenticateToken } = require('../middleware/auth');
const { sanitizeText, isValidEmail } = require('../utils/validation');

const router = express.Router();

const DEFAULT_CATEGORIES = [
  { name: 'Personal', color: '#4F46E5' },
  { name: 'Work', color: '#0EA5E9' },
  { name: 'Study', color: '#10B981' },
  { name: 'Errands', color: '#F59E0B' }
];

function createToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );
}

router.post('/register', async (req, res, next) => {
  try {
    const name = sanitizeText(req.body.name);
    const email = sanitizeText(req.body.email).toLowerCase();
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    const errors = {};
    if (!name || name.length < 2) {
      errors.name = 'Name must be at least 2 characters.';
    } else if (name.length > 80) {
      errors.name = 'Name must be 80 characters or fewer.';
    }

    if (!email || !isValidEmail(email)) {
      errors.email = 'Please enter a valid email address.';
    }

    if (!password || password.length < 8) {
      errors.password = 'Password must be at least 8 characters long.';
    } else if (password.length > 128) {
      errors.password = 'Password is too long.';
    }

    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ error: 'Please fix the highlighted fields.', errors });
    }

    const existing = queryOne('SELECT id FROM users WHERE email = ?', [email]);
    if (existing) {
      return res.status(409).json({
        error: 'An account with this email already exists.',
        errors: { email: 'This email is already registered.' }
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const newUser = transaction(() => {
      const insert = run(
        'INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)',
        [name, email, passwordHash]
      );
      const userId = insert.lastInsertRowid;

      for (const cat of DEFAULT_CATEGORIES) {
        run(
          'INSERT INTO categories (user_id, name, color) VALUES (?, ?, ?)',
          [userId, cat.name, cat.color]
        );
      }

      return queryOne('SELECT id, name, email, created_at FROM users WHERE id = ?', [userId]);
    });

    const token = createToken(newUser);
    return res.status(201).json({
      message: 'Account created successfully.',
      token,
      user: newUser
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const email = sanitizeText(req.body.email).toLowerCase();
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    const errors = {};
    if (!email || !isValidEmail(email)) {
      errors.email = 'Please enter a valid email address.';
    }
    if (!password) {
      errors.password = 'Password is required.';
    }

    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ error: 'Please enter your email and password.', errors });
    }

    const userRow = queryOne(
      'SELECT id, name, email, password_hash, created_at FROM users WHERE email = ?',
      [email]
    );

    if (!userRow) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const match = await bcrypt.compare(password, userRow.password_hash);
    if (!match) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const user = {
      id: userRow.id,
      name: userRow.name,
      email: userRow.email,
      created_at: userRow.created_at
    };

    const token = createToken(user);
    return res.json({
      message: 'Signed in successfully.',
      token,
      user
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/me', authenticateToken, (req, res) => {
  res.json({ user: req.user });
});

router.put('/me', authenticateToken, async (req, res, next) => {
  try {
    const name = sanitizeText(req.body.name);
    if (!name || name.length < 2 || name.length > 80) {
      return res.status(400).json({ error: 'Name must be between 2 and 80 characters.' });
    }

    run('UPDATE users SET name = ? WHERE id = ?', [name, req.user.id]);
    const updated = queryOne('SELECT id, name, email, created_at FROM users WHERE id = ?', [req.user.id]);
    return res.json({ message: 'Profile updated.', user: updated });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
