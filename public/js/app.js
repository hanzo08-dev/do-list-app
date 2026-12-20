(function () {
  const Api = window.DoListApi;
  const Reminders = window.DoListReminders;

  const state = {
    user: null,
    authMode: 'login', // 'login' | 'register'
    view: 'today',     // 'today' | 'week' | 'pending' | 'overdue' | 'completed' | 'all'
    categoryId: null,
    priority: '',
    search: '',
    sort: 'due_asc',
    tasks: [],
    categories: [],
    counts: { total: 0, pending: 0, completed: 0, today: 0, week: 0, overdue: 0 },
    deferredInstallPrompt: null,
    confirmCallback: null
  };

  // ---------- Helpers ----------
  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getLocalDateStr(dateObj = new Date()) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function addLocalDays(days) {
    const dt = new Date();
    dt.setDate(dt.getDate() + days);
    return getLocalDateStr(dt);
  }

  function toDatetimeLocalValue(isoString) {
    if (!isoString) return '';
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function formatDisplayDate(dateStr) {
    if (!dateStr) return '';
    const today = getLocalDateStr();
    const tomorrow = addLocalDays(1);
    const yesterday = addLocalDays(-1);
    if (dateStr === today) return 'Today';
    if (dateStr === tomorrow) return 'Tomorrow';
    if (dateStr === yesterday) return 'Yesterday';
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  }

  function formatDayGroupHeader(dateStr) {
    const today = getLocalDateStr();
    const tomorrow = addLocalDays(1);
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const full = dt.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
    if (dateStr === today) return `Today — ${full}`;
    if (dateStr === tomorrow) return `Tomorrow — ${full}`;
    return full;
  }

  function showToast(message, type = 'default') {
    const container = $('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.2s';
      setTimeout(() => toast.remove(), 220);
    }, 3200);
  }

  // ---------- Theme ----------
  function initTheme() {
    const saved = localStorage.getItem('dolist_theme');
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const theme = saved || (prefersDark ? 'dark' : 'light');
    applyTheme(theme);
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('dolist_theme', theme);
    const icon = $('theme-icon');
    if (icon) icon.textContent = theme === 'dark' ? '☀️' : '🌙';
  }

  // ---------- Notifications UI ----------
  function updateNotificationButton() {
    const status = Reminders.getPermissionStatus();
    const dot = $('notif-dot');
    const label = $('notif-label');
    if (!dot || !label) return;

    dot.className = 'status-dot';
    if (status === 'granted') {
      dot.classList.add('granted');
      label.textContent = 'Alerts On';
    } else if (status === 'denied') {
      dot.classList.add('denied');
      label.textContent = 'Alerts Blocked';
    } else if (status === 'unsupported') {
      label.textContent = 'In-App Alerts';
    } else {
      label.textContent = 'Enable Alerts';
    }
  }

  // ---------- Auth Flow ----------
  function setAuthMode(mode) {
    state.authMode = mode;
    const isReg = mode === 'register';
    $('tab-login').classList.toggle('active', !isReg);
    $('tab-login').setAttribute('aria-selected', String(!isReg));
    $('tab-register').classList.toggle('active', isReg);
    $('tab-register').setAttribute('aria-selected', String(isReg));
    $('field-name-wrap').classList.toggle('hidden', !isReg);
    $('auth-password').setAttribute('autocomplete', isReg ? 'new-password' : 'current-password');
    $('auth-submit').textContent = isReg ? 'Create Account' : 'Sign In';
    clearAuthErrors();
  }

  function clearAuthErrors() {
    $('auth-alert').classList.add('hidden');
    $('auth-alert').textContent = '';
    ['name', 'email', 'password'].forEach((f) => {
      $(`err-auth-${f}`).textContent = '';
      $(`auth-${f}`).classList.remove('invalid');
    });
  }

  function showAuthView() {
    Reminders.stop();
    $('app-view').classList.add('hidden');
    $('auth-view').classList.remove('hidden');
    clearAuthErrors();
  }

  async function enterApp(user) {
    state.user = user;
    $('auth-view').classList.add('hidden');
    $('app-view').classList.remove('hidden');

    $('user-name').textContent = user.name;
    $('user-email').textContent = user.email;
    $('user-avatar').textContent = (user.name || 'U').trim().charAt(0).toUpperCase();

    updateNotificationButton();
    await Promise.all([loadCategories(), loadTasks()]);
    Reminders.start((msg, type) => {
      showToast(msg, type);
      loadTasks();
      loadCategories();
    });
  }

  window.onAuthExpired = () => {
    Api.setToken(null);
    state.user = null;
    showAuthView();
    showToast('Session expired. Please sign in again.', 'error');
  };

  async function handleAuthSubmit(e) {
    e.preventDefault();
    clearAuthErrors();

    const name = $('auth-name').value.trim();
    const email = $('auth-email').value.trim();
    const password = $('auth-password').value;

    let hasError = false;
    if (state.authMode === 'register' && name.length < 2) {
      $('err-auth-name').textContent = 'Please enter your name (at least 2 characters).';
      $('auth-name').classList.add('invalid');
      hasError = true;
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      $('err-auth-email').textContent = 'Please enter a valid email address.';
      $('auth-email').classList.add('invalid');
      hasError = true;
    }
    if (state.authMode === 'register' && password.length < 8) {
      $('err-auth-password').textContent = 'Password must be at least 8 characters.';
      $('auth-password').classList.add('invalid');
      hasError = true;
    } else if (!password) {
      $('err-auth-password').textContent = 'Please enter your password.';
      $('auth-password').classList.add('invalid');
      hasError = true;
    }

    if (hasError) return;

    const btn = $('auth-submit');
    btn.disabled = true;
    btn.textContent = state.authMode === 'register' ? 'Creating account...' : 'Signing in...';

    try {
      const res =
        state.authMode === 'register'
          ? await Api.auth.register({ name, email, password })
          : await Api.auth.login({ email, password });

      Api.setToken(res.token);
      $('auth-form').reset();
      showToast(res.message || 'Welcome to Do List!', 'success');
      await enterApp(res.user);
    } catch (err) {
      $('auth-alert').textContent = err.message;
      $('auth-alert').classList.remove('hidden');
      if (err.errors) {
        Object.entries(err.errors).forEach(([field, msg]) => {
          const el = $(`err-auth-${field}`);
          if (el) el.textContent = msg;
        });
      }
    } finally {
      btn.disabled = false;
      btn.textContent = state.authMode === 'register' ? 'Create Account' : 'Sign In';
    }
  }

  // ---------- Categories ----------
  async function loadCategories() {
    try {
      const { categories } = await Api.categories.list();
      state.categories = categories || [];
      renderCategories();
      populateCategoryDropdown();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderCategories() {
    const container = $('category-list');
    if (state.categories.length === 0) {
      container.innerHTML = '<p style="font-size:0.8rem;color:var(--text-muted);padding:4px 8px;margin:0;">No custom lists yet.</p>';
      return;
    }

    container.innerHTML = state.categories
      .map((cat) => {
        const active = state.categoryId === cat.id ? 'active' : '';
        return `
          <div class="category-row">
            <button type="button" class="nav-item ${active}" data-category-id="${cat.id}">
              <span class="category-dot" style="background:${escapeHtml(cat.color)}"></span>
              <span class="nav-label">${escapeHtml(cat.name)}</span>
              <span class="nav-badge">${Number(cat.pending_count || 0)}</span>
            </button>
            <button type="button" class="cat-del-btn" data-delete-category="${cat.id}" data-category-name="${escapeHtml(cat.name)}" title="Delete list" aria-label="Delete list ${escapeHtml(cat.name)}">×</button>
          </div>
        `;
      })
      .join('');
  }

  function populateCategoryDropdown() {
    const select = $('task-category');
    const prev = select.value;
    select.innerHTML =
      '<option value="">No list (Inbox)</option>' +
      state.categories
        .map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`)
        .join('');
    if (prev) select.value = prev;
  }

  // ---------- Tasks Loading & Rendering ----------
  async function loadTasks() {
    try {
      const data = await Api.tasks.list({
        view: state.categoryId ? 'all' : state.view,
        category_id: state.categoryId || '',
        priority: state.priority,
        search: state.search,
        sort: state.sort,
        local_date: getLocalDateStr()
      });

      state.tasks = data.tasks || [];
      state.counts = data.counts || state.counts;
      updateCountsUI();
      updateViewHeader();
      renderTasks();
    } catch (err) {
      $('task-container').innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">⚠️</div>
          <h3>Couldn't load your tasks</h3>
          <p>${escapeHtml(err.message)}</p>
          <button type="button" class="btn btn-primary" id="btn-retry-load">Try Again</button>
        </div>
      `;
      const retry = $('btn-retry-load');
      if (retry) retry.addEventListener('click', loadTasks);
    }
  }

  function updateCountsUI() {
    const c = state.counts;
    $('badge-today').textContent = c.today;
    $('badge-week').textContent = c.week;
    $('badge-pending').textContent = c.pending;
    $('badge-overdue').textContent = c.overdue;
    $('badge-completed').textContent = c.completed;
    $('badge-all').textContent = c.total;

    const pct = c.total > 0 ? Math.round((c.completed / c.total) * 100) : 0;
    $('progress-percent').textContent = `${pct}%`;
    $('progress-bar-fill').style.width = `${pct}%`;
    $('progress-bar-role').setAttribute('aria-valuenow', String(pct));
    $('progress-done-text').textContent = `${c.completed} completed`;
    $('progress-pending-text').textContent = `${c.pending} remaining`;

    const showClear = state.view === 'completed' && !state.categoryId && c.completed > 0;
    $('btn-clear-completed').classList.toggle('hidden', !showClear);
  }

  function updateViewHeader() {
    const titleEl = $('view-title');
    const subEl = $('view-subtitle');
    const todayPretty = new Date().toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric'
    });

    if (state.categoryId) {
      const cat = state.categories.find((c) => c.id === state.categoryId);
      titleEl.textContent = cat ? cat.name : 'List';
      subEl.textContent = `${state.tasks.length} task${state.tasks.length === 1 ? '' : 's'} in this list`;
      return;
    }

    const titles = {
      today: ['Today', todayPretty],
      week: ['Next 7 Days', 'Plan your upcoming week day by day'],
      pending: ['Active Tasks', 'Everything still on your plate'],
      overdue: ['Overdue', 'Tasks past their due date that need attention'],
      completed: ['Completed', 'Finished tasks you can review or clear'],
      all: ['All Tasks', 'Complete overview of all your tasks']
    };

    const [t, s] = titles[state.view] || titles.all;
    titleEl.textContent = t;
    subEl.textContent = s;
  }

  function renderTaskCard(task) {
    const todayStr = getLocalDateStr();
    const isCompleted = task.status === 'completed';
    const isOverdue = !isCompleted && task.due_date && task.due_date < todayStr;

    const dueLabel = task.due_date
      ? `${formatDisplayDate(task.due_date)}${task.due_time ? ` at ${task.due_time}` : ''}`
      : '';

    const remLabel =
      task.reminder_at && !isCompleted
        ? new Date(task.reminder_at).toLocaleString(undefined, {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
          })
        : '';

    return `
      <article class="task-card priority-${escapeHtml(task.priority)} ${isCompleted ? 'completed' : ''}" data-task-id="${task.id}">
        <button type="button" class="task-check ${isCompleted ? 'checked' : ''}" data-action="toggle" data-id="${task.id}" aria-label="${isCompleted ? 'Mark as incomplete' : 'Mark as complete'}" aria-pressed="${isCompleted}">
          ${isCompleted ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" width="14" height="14"><polyline points="20 6 9 17 4 12"></polyline></svg>' : ''}
        </button>

        <div class="task-body">
          <div class="task-title-row">
            <span class="task-title">${escapeHtml(task.title)}</span>
          </div>
          ${task.description ? `<p class="task-desc">${escapeHtml(task.description)}</p>` : ''}

          <div class="task-meta">
            <span class="meta-pill p-${escapeHtml(task.priority)}">${escapeHtml(task.priority.charAt(0).toUpperCase() + task.priority.slice(1))}</span>
            ${dueLabel ? `<span class="meta-pill ${isOverdue ? 'overdue' : ''}">📅 ${escapeHtml(dueLabel)}${isOverdue ? ' • Overdue' : ''}</span>` : ''}
            ${remLabel ? `<span class="meta-pill reminder">🔔 ${escapeHtml(remLabel)}</span>` : ''}
            ${task.category_name ? `<span class="meta-pill"><span class="category-dot" style="background:${escapeHtml(task.category_color || '#4F46E5')}"></span> ${escapeHtml(task.category_name)}</span>` : ''}
          </div>
        </div>

        <div class="task-actions">
          <button type="button" class="icon-btn subtle" data-action="edit" data-id="${task.id}" title="Edit task" aria-label="Edit ${escapeHtml(task.title)}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
              <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
              <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
            </svg>
          </button>
          <button type="button" class="icon-btn subtle" data-action="delete" data-id="${task.id}" title="Delete task" aria-label="Delete ${escapeHtml(task.title)}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
              <polyline points="3 6 5 6 21 6"></polyline>
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path>
              <path d="M10 11v6"></path>
              <path d="M14 11v6"></path>
            </svg>
          </button>
        </div>
      </article>
    `;
  }

  function renderEmptyState() {
    const hasFilters = Boolean(state.search || state.priority);
    if (hasFilters) {
      return `
        <div class="empty-state">
          <div class="empty-icon">🔍</div>
          <h3>No matching tasks</h3>
          <p>No tasks matched your current search or priority filter.</p>
          <button type="button" class="btn btn-secondary" id="btn-reset-filters">Clear Filters</button>
        </div>
      `;
    }

    const presets = {
      today: ['☀️', 'All clear for today!', 'Add a task above or schedule something for today to stay focused.'],
      week: ['📅', 'Your week is wide open', 'Tasks due within the next 7 days will automatically appear here grouped by day.'],
      overdue: ['🎉', 'Zero overdue tasks!', 'You are right on schedule. Great job keeping up!'],
      completed: ['✨', 'No completed tasks yet', 'Check off tasks as you finish them to build momentum and track progress.'],
      pending: ['🧘', 'Nothing pending right now', 'Enjoy the calm, or add a new task whenever inspiration strikes.'],
      all: ['📝', 'Welcome to Do List', 'Create your first task with a due date, priority, and reminder to get started.']
    };

    const [icon, heading, text] = state.categoryId
      ? ['📂', 'This list is empty', 'Add a task and assign it to this list to keep related work together.']
      : presets[state.view] || presets.all;

    return `
      <div class="empty-state">
        <div class="empty-icon">${icon}</div>
        <h3>${heading}</h3>
        <p>${text}</p>
        <button type="button" class="btn btn-primary" id="btn-empty-add">+ Add Task</button>
      </div>
    `;
  }

  function renderTasks() {
    const container = $('task-container');

    if (state.tasks.length === 0) {
      container.innerHTML = renderEmptyState();
      const resetBtn = $('btn-reset-filters');
      if (resetBtn) {
        resetBtn.addEventListener('click', () => {
          state.search = '';
          state.priority = '';
          $('search-input').value = '';
          $('filter-priority').value = '';
          loadTasks();
        });
      }
      const addBtn = $('btn-empty-add');
      if (addBtn) addBtn.addEventListener('click', () => openTaskModal());
      return;
    }

    const todayStr = getLocalDateStr();

    // Grouped by day for Week view
    if (!state.categoryId && state.view === 'week') {
      const byDay = new Map();
      state.tasks.forEach((task) => {
        const key = task.due_date || 'unscheduled';
        if (!byDay.has(key)) byDay.set(key, []);
        byDay.get(key).push(task);
      });

      const sortedDays = Array.from(byDay.keys()).sort();
      container.innerHTML = sortedDays
        .map((day) => {
          const items = byDay.get(day);
          return `
            <section class="task-group">
              <div class="task-group-header">
                <h3 class="task-group-title">${escapeHtml(formatDayGroupHeader(day))}</h3>
                <span class="task-group-count">${items.length} task${items.length === 1 ? '' : 's'}</span>
              </div>
              <div class="task-list">${items.map(renderTaskCard).join('')}</div>
            </section>
          `;
        })
        .join('');
      return;
    }

    // Separate Overdue & Today sections in Today view
    if (!state.categoryId && state.view === 'today') {
      const overdueTasks = state.tasks.filter((t) => t.status === 'pending' && t.due_date && t.due_date < todayStr);
      const todayTasks = state.tasks.filter((t) => !(t.status === 'pending' && t.due_date && t.due_date < todayStr));

      let html = '';
      if (overdueTasks.length > 0) {
        html += `
          <section class="task-group">
            <div class="task-group-header">
              <h3 class="task-group-title overdue-title">Overdue</h3>
              <span class="task-group-count">${overdueTasks.length}</span>
            </div>
            <div class="task-list">${overdueTasks.map(renderTaskCard).join('')}</div>
          </section>
        `;
      }
      if (todayTasks.length > 0) {
        html += `
          <section class="task-group">
            <div class="task-group-header">
              <h3 class="task-group-title">Due Today</h3>
              <span class="task-group-count">${todayTasks.length}</span>
            </div>
            <div class="task-list">${todayTasks.map(renderTaskCard).join('')}</div>
          </section>
        `;
      }
      container.innerHTML = html;
      return;
    }

    container.innerHTML = `<div class="task-list">${state.tasks.map(renderTaskCard).join('')}</div>`;
  }

  // ---------- Task Modal ----------
  function clearTaskFormErrors() {
    $('task-form-alert').classList.add('hidden');
    $('task-form-alert').textContent = '';
    ['title', 'description', 'due-date', 'due-time', 'reminder'].forEach((f) => {
      const el = $(`err-task-${f}`);
      if (el) el.textContent = '';
    });
    ['task-title', 'task-description', 'task-due-date', 'task-due-time', 'task-reminder'].forEach((id) => {
      const el = $(id);
      if (el) el.classList.remove('invalid');
    });
  }

  function openTaskModal(task = null) {
    clearTaskFormErrors();
    $('task-form').reset();

    if (task) {
      $('task-modal-title').textContent = 'Edit Task';
      $('btn-save-task').textContent = 'Update Task';
      $('task-id').value = task.id;
      $('task-title').value = task.title || '';
      $('task-description').value = task.description || '';
      $('task-category').value = task.category_id || '';
      $('task-priority').value = task.priority || 'medium';
      $('task-due-date').value = task.due_date || '';
      $('task-due-time').value = task.due_time || '';
      $('task-reminder').value = toDatetimeLocalValue(task.reminder_at);
    } else {
      $('task-modal-title').textContent = 'New Task';
      $('btn-save-task').textContent = 'Save Task';
      $('task-id').value = '';
      $('task-priority').value = 'medium';
      if (state.categoryId) {
        $('task-category').value = String(state.categoryId);
      }
      if (!state.categoryId && state.view === 'today') {
        $('task-due-date').value = getLocalDateStr();
      }
    }

    $('task-modal').classList.remove('hidden');
    setTimeout(() => $('task-title').focus(), 40);
  }

  function closeTaskModal() {
    $('task-modal').classList.add('hidden');
  }

  async function handleTaskSubmit(e) {
    e.preventDefault();
    clearTaskFormErrors();

    const id = $('task-id').value;
    const title = $('task-title').value.trim();
    const description = $('task-description').value.trim();
    const category_id = $('task-category').value ? Number($('task-category').value) : null;
    const priority = $('task-priority').value;
    const due_date = $('task-due-date').value || null;
    const due_time = $('task-due-time').value || null;
    const reminderRaw = $('task-reminder').value;

    let hasError = false;
    if (!title) {
      $('err-task-title').textContent = 'Please enter a task title.';
      $('task-title').classList.add('invalid');
      hasError = true;
    }
    if (due_time && !due_date) {
      $('err-task-due-date').textContent = 'Please select a due date when setting a time.';
      $('task-due-date').classList.add('invalid');
      hasError = true;
    }

    let reminder_at = null;
    if (reminderRaw) {
      const parsed = new Date(reminderRaw);
      if (Number.isNaN(parsed.getTime())) {
        $('err-task-reminder').textContent = 'Invalid reminder date/time.';
        $('task-reminder').classList.add('invalid');
        hasError = true;
      } else {
        reminder_at = parsed.toISOString();
      }
    }

    if (hasError) return;

    const btn = $('btn-save-task');
    btn.disabled = true;

    try {
      const payload = { title, description, category_id, priority, due_date, due_time, reminder_at };
      const res = id ? await Api.tasks.update(id, payload) : await Api.tasks.create(payload);

      closeTaskModal();
      showToast(res.message || 'Task saved.', 'success');
      await Promise.all([loadTasks(), loadCategories()]);
      Reminders.checkNow();
    } catch (err) {
      $('task-form-alert').textContent = err.message;
      $('task-form-alert').classList.remove('hidden');
    } finally {
      btn.disabled = false;
    }
  }

  async function handleQuickAdd(e) {
    e.preventDefault();
    const input = $('quick-add-input');
    const title = input.value.trim();
    if (!title) {
      input.focus();
      showToast('Enter a task title first.', 'error');
      return;
    }

    const payload = {
      title,
      priority: state.priority || 'medium',
      category_id: state.categoryId || null,
      due_date: !state.categoryId && (state.view === 'today' || state.view === 'week') ? getLocalDateStr() : null
    };

    try {
      await Api.tasks.create(payload);
      input.value = '';
      showToast('Task added!', 'success');
      await Promise.all([loadTasks(), loadCategories()]);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  // ---------- Confirmation Modal ----------
  function openConfirm(title, message, okLabel, callback) {
    $('confirm-title').textContent = title;
    $('confirm-message').textContent = message;
    $('btn-confirm-ok').textContent = okLabel || 'Delete';
    state.confirmCallback = callback;
    $('confirm-modal').classList.remove('hidden');
  }

  function closeConfirm() {
    $('confirm-modal').classList.add('hidden');
    state.confirmCallback = null;
  }

  // ---------- Navigation Helpers ----------
  function selectView(viewName) {
    state.view = viewName;
    state.categoryId = null;

    document.querySelectorAll('.nav-item[data-view]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === viewName);
    });
    document.querySelectorAll('.bottom-nav-item[data-view]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === viewName);
    });
    renderCategories();
    closeMobileSidebar();
    loadTasks();
  }

  function selectCategory(categoryId) {
    state.categoryId = categoryId;
    document.querySelectorAll('.nav-item[data-view]').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.bottom-nav-item[data-view]').forEach((b) => b.classList.remove('active'));
    renderCategories();
    closeMobileSidebar();
    loadTasks();
  }

  function openMobileSidebar() {
    $('sidebar').classList.add('open');
    $('sidebar-backdrop').classList.remove('hidden');
  }

  function closeMobileSidebar() {
    $('sidebar').classList.remove('open');
    $('sidebar-backdrop').classList.add('hidden');
  }

  // ---------- Quick Date & Reminder Chips ----------
  function handleQuickChipClick(e) {
    const dateChip = e.target.closest('[data-quick-date]');
    if (dateChip) {
      const mode = dateChip.dataset.quickDate;
      if (mode === 'today') $('task-due-date').value = getLocalDateStr();
      else if (mode === 'tomorrow') $('task-due-date').value = addLocalDays(1);
      else if (mode === 'nextweek') $('task-due-date').value = addLocalDays(7);
      else if (mode === 'clear') {
        $('task-due-date').value = '';
        $('task-due-time').value = '';
      }
      return;
    }

    const remChip = e.target.closest('[data-quick-rem]');
    if (remChip) {
      const mode = remChip.dataset.quickRem;
      if (mode === 'clear') {
        $('task-reminder').value = '';
        return;
      }

      const d = $('task-due-date').value || getLocalDateStr();
      const t = $('task-due-time').value || '09:00';
      if (!$('task-due-date').value) $('task-due-date').value = d;
      if (!$('task-due-time').value) $('task-due-time').value = t;

      const base = new Date(`${d}T${t}`);
      if (Number.isNaN(base.getTime())) return;

      if (mode === 'before15') base.setMinutes(base.getMinutes() - 15);
      else if (mode === 'before60') base.setMinutes(base.getMinutes() - 60);

      $('task-reminder').value = toDatetimeLocalValue(base.toISOString());
    }
  }

  // ---------- Event Bindings ----------
  function bindEvents() {
    // Auth
    $('tab-login').addEventListener('click', () => setAuthMode('login'));
    $('tab-register').addEventListener('click', () => setAuthMode('register'));
    $('auth-form').addEventListener('submit', handleAuthSubmit);
    $('toggle-password').addEventListener('click', () => {
      const pw = $('auth-password');
      pw.type = pw.type === 'password' ? 'text' : 'password';
    });

    // Logout
    $('btn-logout').addEventListener('click', () => {
      Api.setToken(null);
      state.user = null;
      showToast('Signed out.');
      showAuthView();
    });

    // Theme
    $('btn-theme').addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme');
      applyTheme(cur === 'dark' ? 'light' : 'dark');
    });

    // Notifications
    $('btn-notifications').addEventListener('click', async () => {
      const res = await Reminders.requestPermission();
      updateNotificationButton();
      if (res === 'granted') {
        showToast('Reminder notifications enabled!', 'success');
      } else if (res === 'denied') {
        showToast('Notifications are blocked in your browser settings. In-app banners will still work.', 'error');
      } else if (res === 'unsupported') {
        showToast('Browser notifications are unavailable here (requires HTTPS). In-app reminders are active.', 'default');
      }
    });

    // Sidebar / Mobile nav
    $('btn-open-sidebar').addEventListener('click', openMobileSidebar);
    $('btn-close-sidebar').addEventListener('click', closeMobileSidebar);
    $('sidebar-backdrop').addEventListener('click', closeMobileSidebar);

    document.querySelectorAll('.nav-item[data-view], .bottom-nav-item[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => selectView(btn.dataset.view));
    });

    // Categories click / delete
    $('category-list').addEventListener('click', (e) => {
      const delBtn = e.target.closest('[data-delete-category]');
      if (delBtn) {
        const cid = Number(delBtn.dataset.deleteCategory);
        const cname = delBtn.dataset.categoryName;
        openConfirm(
          'Delete List?',
          `Delete the list "${cname}"? Your tasks inside it will be kept in Inbox.`,
          'Delete List',
          async () => {
            try {
              const res = await Api.categories.remove(cid);
              if (state.categoryId === cid) state.categoryId = null;
              showToast(res.message, 'success');
              await Promise.all([loadCategories(), loadTasks()]);
            } catch (err) {
              showToast(err.message, 'error');
            }
          }
        );
        return;
      }

      const catBtn = e.target.closest('[data-category-id]');
      if (catBtn) {
        selectCategory(Number(catBtn.dataset.categoryId));
      }
    });

    // Add List inline form
    $('btn-toggle-add-list').addEventListener('click', () => {
      $('add-list-form').classList.toggle('hidden');
      if (!$('add-list-form').classList.contains('hidden')) {
        $('new-list-name').focus();
      }
    });
    $('btn-cancel-add-list').addEventListener('click', () => {
      $('add-list-form').classList.add('hidden');
      $('add-list-form').reset();
    });
    $('add-list-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = $('new-list-name').value.trim();
      const color = $('new-list-color').value || '#4F46E5';
      if (!name) {
        showToast('Please enter a list name.', 'error');
        return;
      }
      try {
        const res = await Api.categories.create({ name, color });
        $('add-list-form').reset();
        $('add-list-form').classList.add('hidden');
        showToast(res.message, 'success');
        await loadCategories();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Search, Filter, Sort
    let searchTimeout = null;
    $('search-input').addEventListener('input', (e) => {
      clearTimeout(searchTimeout);
      searchTimeout = setTimeout(() => {
        state.search = e.target.value.trim();
        loadTasks();
      }, 220);
    });

    $('filter-priority').addEventListener('change', (e) => {
      state.priority = e.target.value;
      loadTasks();
    });

    $('sort-tasks').addEventListener('change', (e) => {
      state.sort = e.target.value;
      loadTasks();
    });

    $('btn-clear-completed').addEventListener('click', () => {
      openConfirm(
        'Clear Completed Tasks?',
        'This will permanently delete all completed tasks from your account.',
        'Clear All',
        async () => {
          try {
            const res = await Api.tasks.clearCompleted();
            showToast(res.message, 'success');
            await Promise.all([loadTasks(), loadCategories()]);
          } catch (err) {
            showToast(err.message, 'error');
          }
        }
      );
    });

    // Quick add & New task buttons
    $('quick-add-form').addEventListener('submit', handleQuickAdd);
    $('btn-new-task').addEventListener('click', () => openTaskModal());
    $('btn-mobile-add').addEventListener('click', () => openTaskModal());

    // Task list delegation
    $('task-container').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const id = Number(btn.dataset.id);
      const action = btn.dataset.action;
      const task = state.tasks.find((t) => t.id === id);

      if (action === 'toggle') {
        try {
          const res = await Api.tasks.toggle(id);
          showToast(res.message, 'success');
          await Promise.all([loadTasks(), loadCategories()]);
          Reminders.checkNow();
        } catch (err) {
          showToast(err.message, 'error');
        }
      } else if (action === 'edit' && task) {
        openTaskModal(task);
      } else if (action === 'delete' && task) {
        openConfirm(
          'Delete Task?',
          `Are you sure you want to permanently delete "${task.title}"?`,
          'Delete',
          async () => {
            try {
              const res = await Api.tasks.remove(id);
              showToast(res.message, 'success');
              await Promise.all([loadTasks(), loadCategories()]);
            } catch (err) {
              showToast(err.message, 'error');
            }
          }
        );
      }
    });

    // Task modal events
    $('task-form').addEventListener('submit', handleTaskSubmit);
    $('task-form').addEventListener('click', handleQuickChipClick);
    $('btn-close-task-modal').addEventListener('click', closeTaskModal);
    $('btn-cancel-task').addEventListener('click', closeTaskModal);
    $('task-modal').addEventListener('click', (e) => {
      if (e.target === $('task-modal')) closeTaskModal();
    });

    // Confirm modal events
    $('btn-confirm-cancel').addEventListener('click', closeConfirm);
    $('confirm-modal').addEventListener('click', (e) => {
      if (e.target === $('confirm-modal')) closeConfirm();
    });
    $('btn-confirm-ok').addEventListener('click', async () => {
      const cb = state.confirmCallback;
      closeConfirm();
      if (cb) await cb();
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeTaskModal();
        closeConfirm();
        closeMobileSidebar();
        return;
      }

      const tag = (e.target && e.target.tagName) || '';
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag);
      if (typing || $('app-view').classList.contains('hidden')) return;

      if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        openTaskModal();
      } else if (e.key === '/') {
        e.preventDefault();
        $('search-input').focus();
      }
    });

    // PWA Install prompt
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      $('btn-install-pwa').classList.remove('hidden');
    });

    $('btn-install-pwa').addEventListener('click', async () => {
      if (!state.deferredInstallPrompt) return;
      state.deferredInstallPrompt.prompt();
      const { outcome } = await state.deferredInstallPrompt.userChoice;
      if (outcome === 'accepted') {
        showToast('Do List is being installed on your device!', 'success');
      }
      state.deferredInstallPrompt = null;
      $('btn-install-pwa').classList.add('hidden');
    });
  }

  // ---------- Register Service Worker & Bootstrap ----------
  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // Non-fatal in non-HTTPS local LAN mode
      });
    }
  }

  async function bootstrap() {
    initTheme();
    bindEvents();
    registerServiceWorker();

    if (!Api.getToken()) {
      showAuthView();
      return;
    }

    try {
      const { user } = await Api.auth.me();
      await enterApp(user);
    } catch (_) {
      Api.setToken(null);
      showAuthView();
    }
  }

  document.addEventListener('DOMContentLoaded', bootstrap);
})();
