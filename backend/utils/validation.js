const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
const COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/;
const PRIORITIES = ['low', 'medium', 'high', 'urgent'];

function sanitizeText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function isValidEmail(email) {
  return EMAIL_REGEX.test(email) && email.length <= 160;
}

function isValidDateString(str) {
  if (!DATE_REGEX.test(str)) return false;
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function isValidTimeString(str) {
  return TIME_REGEX.test(str);
}

function isValidIsoTimestamp(str) {
  if (typeof str !== 'string' || !str.trim()) return false;
  const parsed = Date.parse(str);
  return !Number.isNaN(parsed);
}

function validateTaskPayload(body, isUpdate = false) {
  const errors = {};
  const data = {};

  if (!isUpdate || body.title !== undefined) {
    const title = sanitizeText(body.title);
    if (!title) {
      errors.title = 'Task title is required.';
    } else if (title.length > 160) {
      errors.title = 'Task title must be 160 characters or fewer.';
    } else {
      data.title = title;
    }
  }

  if (body.description !== undefined) {
    const desc = typeof body.description === 'string' ? body.description.trim() : '';
    if (desc.length > 2000) {
      errors.description = 'Description must be 2000 characters or fewer.';
    } else {
      data.description = desc;
    }
  } else if (!isUpdate) {
    data.description = '';
  }

  if (body.priority !== undefined) {
    const p = sanitizeText(body.priority).toLowerCase();
    if (!PRIORITIES.includes(p)) {
      errors.priority = 'Priority must be low, medium, high, or urgent.';
    } else {
      data.priority = p;
    }
  } else if (!isUpdate) {
    data.priority = 'medium';
  }

  if (body.due_date !== undefined) {
    if (body.due_date === null || body.due_date === '') {
      data.due_date = null;
    } else if (!isValidDateString(String(body.due_date))) {
      errors.due_date = 'Due date must be a valid YYYY-MM-DD date.';
    } else {
      data.due_date = String(body.due_date);
    }
  } else if (!isUpdate) {
    data.due_date = null;
  }

  if (body.due_time !== undefined) {
    if (body.due_time === null || body.due_time === '') {
      data.due_time = null;
    } else if (!isValidTimeString(String(body.due_time))) {
      errors.due_time = 'Due time must be in HH:MM (24-hour) format.';
    } else {
      data.due_time = String(body.due_time);
    }
  } else if (!isUpdate) {
    data.due_time = null;
  }

  if (data.due_time && !data.due_date && !isUpdate) {
    errors.due_date = 'Please select a due date when setting a due time.';
  }

  if (body.reminder_at !== undefined) {
    if (body.reminder_at === null || body.reminder_at === '') {
      data.reminder_at = null;
    } else if (!isValidIsoTimestamp(String(body.reminder_at))) {
      errors.reminder_at = 'Reminder time must be a valid date and time.';
    } else {
      data.reminder_at = new Date(body.reminder_at).toISOString();
    }
  } else if (!isUpdate) {
    data.reminder_at = null;
  }

  if (body.category_id !== undefined) {
    if (body.category_id === null || body.category_id === '') {
      data.category_id = null;
    } else {
      const cid = Number(body.category_id);
      if (!Number.isInteger(cid) || cid <= 0) {
        errors.category_id = 'Invalid list/category selected.';
      } else {
        data.category_id = cid;
      }
    }
  } else if (!isUpdate) {
    data.category_id = null;
  }

  if (body.status !== undefined) {
    if (body.status !== 'pending' && body.status !== 'completed') {
      errors.status = 'Status must be pending or completed.';
    } else {
      data.status = body.status;
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data
  };
}

module.exports = {
  sanitizeText,
  isValidEmail,
  isValidDateString,
  isValidTimeString,
  isValidIsoTimestamp,
  COLOR_REGEX,
  PRIORITIES,
  validateTaskPayload
};
