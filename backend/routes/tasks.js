const express = require('express');
const { queryAll, queryOne, run } = require('../db/database');
const { authenticateToken } = require('../middleware/auth');
const { validateTaskPayload, isValidDateString, PRIORITIES } = require('../utils/validation');

const router = express.Router();
router.use(authenticateToken);

function getTodayString(localDateParam) {
  if (localDateParam && isValidDateString(localDateParam)) {
    return localDateParam;
  }
  return new Date().toISOString().slice(0, 10);
}

function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function fetchTaskById(taskId, userId) {
  return queryOne(
    `SELECT t.*, c.name AS category_name, c.color AS category_color
     FROM tasks t
     LEFT JOIN categories c ON c.id = t.category_id
     WHERE t.id = ? AND t.user_id = ?`,
    [taskId, userId]
  );
}

function computeSummaryCounts(userId, todayStr) {
  const weekEndStr = addDays(todayStr, 6);
  const row = queryOne(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
       SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed,
       SUM(CASE WHEN status = 'pending' AND due_date = ? THEN 1 ELSE 0 END) AS today,
       SUM(CASE WHEN status = 'pending' AND due_date IS NOT NULL AND due_date >= ? AND due_date <= ? THEN 1 ELSE 0 END) AS week,
       SUM(CASE WHEN status = 'pending' AND due_date IS NOT NULL AND due_date < ? THEN 1 ELSE 0 END) AS overdue
     FROM tasks
     WHERE user_id = ?`,
    [todayStr, todayStr, weekEndStr, todayStr, userId]
  );

  return {
    total: Number(row?.total || 0),
    pending: Number(row?.pending || 0),
    completed: Number(row?.completed || 0),
    today: Number(row?.today || 0),
    week: Number(row?.week || 0),
    overdue: Number(row?.overdue || 0)
  };
}

// GET /api/tasks
router.get('/', (req, res, next) => {
  try {
    const view = String(req.query.view || 'today').toLowerCase();
    const priority = req.query.priority ? String(req.query.priority).toLowerCase() : '';
    const categoryId = req.query.category_id ? Number(req.query.category_id) : null;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const sort = String(req.query.sort || 'due_asc').toLowerCase();
    const todayStr = getTodayString(req.query.local_date);
    const weekEndStr = addDays(todayStr, 6);

    const conditions = ['t.user_id = ?'];
    const params = [req.user.id];

    if (view === 'today') {
      // Show pending tasks due today OR overdue, plus tasks completed today
      conditions.push(`((t.status = 'pending' AND t.due_date IS NOT NULL AND t.due_date <= ?) OR (t.status = 'completed' AND t.due_date = ?))`);
      params.push(todayStr, todayStr);
    } else if (view === 'week') {
      conditions.push(`t.due_date IS NOT NULL AND t.due_date >= ? AND t.due_date <= ?`);
      params.push(todayStr, weekEndStr);
    } else if (view === 'overdue') {
      conditions.push(`t.status = 'pending' AND t.due_date IS NOT NULL AND t.due_date < ?`);
      params.push(todayStr);
    } else if (view === 'pending') {
      conditions.push(`t.status = 'pending'`);
    } else if (view === 'completed') {
      conditions.push(`t.status = 'completed'`);
    }
    // view === 'all' applies no status/date restriction

    if (priority && PRIORITIES.includes(priority)) {
      conditions.push('t.priority = ?');
      params.push(priority);
    }

    if (Number.isInteger(categoryId) && categoryId > 0) {
      conditions.push('t.category_id = ?');
      params.push(categoryId);
    }

    if (search) {
      conditions.push('(lower(t.title) LIKE lower(?) OR lower(t.description) LIKE lower(?))');
      const like = `%${search}%`;
      params.push(like, like);
    }

    let orderBy = `
      CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END ASC,
      CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END ASC,
      t.due_date ASC,
      CASE WHEN t.due_time IS NULL THEN 1 ELSE 0 END ASC,
      t.due_time ASC,
      CASE t.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END ASC,
      t.id DESC
    `;

    if (sort === 'due_desc') {
      orderBy = `
        CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END ASC,
        CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END ASC,
        t.due_date DESC,
        t.due_time DESC,
        t.id DESC
      `;
    } else if (sort === 'priority') {
      orderBy = `
        CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END ASC,
        CASE t.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END ASC,
        CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END ASC,
        t.due_date ASC,
        t.id DESC
      `;
    } else if (sort === 'newest') {
      orderBy = `t.created_at DESC, t.id DESC`;
    }

    const sql = `
      SELECT t.*, c.name AS category_name, c.color AS category_color
      FROM tasks t
      LEFT JOIN categories c ON c.id = t.category_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY ${orderBy}
    `;

    const tasks = queryAll(sql, params);
    const counts = computeSummaryCounts(req.user.id, todayStr);

    res.json({ tasks, counts, meta: { today: todayStr, week_end: weekEndStr } });
  } catch (err) {
    next(err);
  }
});

// GET /api/tasks/reminders/due
router.get('/reminders/due', (req, res, next) => {
  try {
    const nowIso = new Date().toISOString();
    const reminders = queryAll(
      `SELECT t.*, c.name AS category_name, c.color AS category_color
       FROM tasks t
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE t.user_id = ?
         AND t.status = 'pending'
         AND t.reminder_at IS NOT NULL
         AND t.reminder_sent = 0
         AND t.reminder_at <= ?
       ORDER BY t.reminder_at ASC`,
      [req.user.id, nowIso]
    );
    res.json({ reminders, server_time: nowIso });
  } catch (err) {
    next(err);
  }
});

// POST /api/tasks
router.post('/', (req, res, next) => {
  try {
    const { valid, errors, data } = validateTaskPayload(req.body, false);
    if (!valid) {
      return res.status(400).json({ error: 'Please fix the highlighted task fields.', errors });
    }

    if (data.category_id !== null) {
      const cat = queryOne(
        'SELECT id FROM categories WHERE id = ? AND user_id = ?',
        [data.category_id, req.user.id]
      );
      if (!cat) {
        return res.status(400).json({
          error: 'Selected list does not exist.',
          errors: { category_id: 'Selected list does not exist.' }
        });
      }
    }

    const result = run(
      `INSERT INTO tasks
       (user_id, category_id, title, description, due_date, due_time, priority, reminder_at, reminder_sent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`,
      [
        req.user.id,
        data.category_id,
        data.title,
        data.description,
        data.due_date,
        data.due_time,
        data.priority,
        data.reminder_at
      ]
    );

    const task = fetchTaskById(result.lastInsertRowid, req.user.id);
    return res.status(201).json({
      message: 'Task added successfully.',
      task
    });
  } catch (err) {
    return next(err);
  }
});

// PUT /api/tasks/:id
router.put('/:id', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid task ID.' });
    }

    const existing = queryOne('SELECT * FROM tasks WHERE id = ? AND user_id = ?', [id, req.user.id]);
    if (!existing) {
      return res.status(404).json({ error: 'Task not found.' });
    }

    const { valid, errors, data } = validateTaskPayload(req.body, true);
    if (!valid) {
      return res.status(400).json({ error: 'Please fix the highlighted task fields.', errors });
    }

    const mergedDueDate = data.due_date !== undefined ? data.due_date : existing.due_date;
    const mergedDueTime = data.due_time !== undefined ? data.due_time : existing.due_time;
    if (mergedDueTime && !mergedDueDate) {
      return res.status(400).json({
        error: 'Please select a due date when setting a due time.',
        errors: { due_date: 'Due date is required when due time is set.' }
      });
    }

    if (data.category_id !== undefined && data.category_id !== null) {
      const cat = queryOne(
        'SELECT id FROM categories WHERE id = ? AND user_id = ?',
        [data.category_id, req.user.id]
      );
      if (!cat) {
        return res.status(400).json({
          error: 'Selected list does not exist.',
          errors: { category_id: 'Selected list does not exist.' }
        });
      }
    }

    const nextTitle = data.title !== undefined ? data.title : existing.title;
    const nextDescription = data.description !== undefined ? data.description : existing.description;
    const nextCategoryId = data.category_id !== undefined ? data.category_id : existing.category_id;
    const nextPriority = data.priority !== undefined ? data.priority : existing.priority;
    const nextReminderAt = data.reminder_at !== undefined ? data.reminder_at : existing.reminder_at;
    const nextStatus = data.status !== undefined ? data.status : existing.status;

    const reminderChanged = nextReminderAt !== existing.reminder_at;
    const nextReminderSent = reminderChanged ? 0 : existing.reminder_sent;
    const nextCompletedAt =
      nextStatus === 'completed'
        ? existing.completed_at || new Date().toISOString()
        : null;

    run(
      `UPDATE tasks
       SET title = ?,
           description = ?,
           category_id = ?,
           due_date = ?,
           due_time = ?,
           priority = ?,
           reminder_at = ?,
           reminder_sent = ?,
           status = ?,
           completed_at = ?,
           updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
       WHERE id = ? AND user_id = ?`,
      [
        nextTitle,
        nextDescription,
        nextCategoryId,
        mergedDueDate,
        mergedDueTime,
        nextPriority,
        nextReminderAt,
        nextReminderSent,
        nextStatus,
        nextCompletedAt,
        id,
        req.user.id
      ]
    );

    const updated = fetchTaskById(id, req.user.id);
    return res.json({
      message: 'Task updated.',
      task: updated
    });
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/tasks/:id/toggle
router.patch('/:id/toggle', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid task ID.' });
    }

    const existing = queryOne('SELECT * FROM tasks WHERE id = ? AND user_id = ?', [id, req.user.id]);
    if (!existing) {
      return res.status(404).json({ error: 'Task not found.' });
    }

    const nextStatus = existing.status === 'completed' ? 'pending' : 'completed';
    const completedAt = nextStatus === 'completed' ? new Date().toISOString() : null;

    run(
      `UPDATE tasks
       SET status = ?,
           completed_at = ?,
           reminder_sent = CASE WHEN ? = 'completed' THEN 1 ELSE reminder_sent END,
           updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
       WHERE id = ? AND user_id = ?`,
      [nextStatus, completedAt, nextStatus, id, req.user.id]
    );

    const updated = fetchTaskById(id, req.user.id);
    return res.json({
      message: nextStatus === 'completed' ? 'Task marked as completed.' : 'Task reopened.',
      task: updated
    });
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/tasks/:id/reminder-ack
router.patch('/:id/reminder-ack', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid task ID.' });
    }

    const existing = queryOne('SELECT * FROM tasks WHERE id = ? AND user_id = ?', [id, req.user.id]);
    if (!existing) {
      return res.status(404).json({ error: 'Task not found.' });
    }

    const snoozeMinutes = req.body.snooze_minutes ? Number(req.body.snooze_minutes) : 0;
    if (snoozeMinutes > 0 && snoozeMinutes <= 1440) {
      const nextTime = new Date(Date.now() + snoozeMinutes * 60 * 1000).toISOString();
      run(
        `UPDATE tasks
         SET reminder_at = ?, reminder_sent = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
         WHERE id = ? AND user_id = ?`,
        [nextTime, id, req.user.id]
      );
      const updated = fetchTaskById(id, req.user.id);
      return res.json({
        message: `Reminder snoozed for ${snoozeMinutes} minutes.`,
        task: updated
      });
    }

    run(
      `UPDATE tasks
       SET reminder_sent = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
       WHERE id = ? AND user_id = ?`,
      [id, req.user.id]
    );
    const updated = fetchTaskById(id, req.user.id);
    return res.json({ message: 'Reminder dismissed.', task: updated });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/tasks/completed/clear
router.delete('/completed/clear', (req, res, next) => {
  try {
    const result = run(
      `DELETE FROM tasks WHERE user_id = ? AND status = 'completed'`,
      [req.user.id]
    );
    return res.json({
      message: `Cleared ${result.changes} completed task${result.changes === 1 ? '' : 's'}.`,
      deleted_count: result.changes
    });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/tasks/:id
router.delete('/:id', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid task ID.' });
    }

    const existing = queryOne('SELECT id, title FROM tasks WHERE id = ? AND user_id = ?', [id, req.user.id]);
    if (!existing) {
      return res.status(404).json({ error: 'Task not found.' });
    }

    run('DELETE FROM tasks WHERE id = ? AND user_id = ?', [id, req.user.id]);
    return res.json({ message: 'Task deleted.' });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
