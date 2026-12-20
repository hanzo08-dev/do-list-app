const express = require('express');
const { queryAll, queryOne, run } = require('../db/database');
const { authenticateToken } = require('../middleware/auth');
const { sanitizeText, COLOR_REGEX } = require('../utils/validation');

const router = express.Router();
router.use(authenticateToken);

router.get('/', (req, res, next) => {
  try {
    const categories = queryAll(
      `SELECT c.id, c.name, c.color, c.created_at,
              SUM(CASE WHEN t.status = 'pending' THEN 1 ELSE 0 END) AS pending_count,
              COUNT(t.id) AS total_count
       FROM categories c
       LEFT JOIN tasks t ON t.category_id = c.id AND t.user_id = c.user_id
       WHERE c.user_id = ?
       GROUP BY c.id
       ORDER BY c.id ASC`,
      [req.user.id]
    );
    res.json({ categories });
  } catch (err) {
    next(err);
  }
});

router.post('/', (req, res, next) => {
  try {
    const name = sanitizeText(req.body.name);
    const color = sanitizeText(req.body.color) || '#4F46E5';

    if (!name || name.length > 40) {
      return res.status(400).json({ error: 'List name must be between 1 and 40 characters.' });
    }
    if (!COLOR_REGEX.test(color)) {
      return res.status(400).json({ error: 'Please pick a valid hex color.' });
    }

    const dup = queryOne(
      'SELECT id FROM categories WHERE user_id = ? AND lower(name) = lower(?)',
      [req.user.id, name]
    );
    if (dup) {
      return res.status(409).json({ error: 'You already have a list with this name.' });
    }

    const result = run(
      'INSERT INTO categories (user_id, name, color) VALUES (?, ?, ?)',
      [req.user.id, name, color]
    );

    const created = queryOne(
      'SELECT id, name, color, created_at, 0 AS pending_count, 0 AS total_count FROM categories WHERE id = ?',
      [result.lastInsertRowid]
    );

    return res.status(201).json({
      message: `List "${name}" created.`,
      category: created
    });
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid list ID.' });
    }

    const existing = queryOne(
      'SELECT id, name FROM categories WHERE id = ? AND user_id = ?',
      [id, req.user.id]
    );
    if (!existing) {
      return res.status(404).json({ error: 'List not found.' });
    }

    run('DELETE FROM categories WHERE id = ? AND user_id = ?', [id, req.user.id]);
    return res.json({ message: `List "${existing.name}" deleted.` });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
