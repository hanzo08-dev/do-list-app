(function (global) {
  const TOKEN_KEY = 'dolist_auth_token';

  function getToken() {
    return localStorage.getItem(TOKEN_KEY);
  }

  function setToken(token) {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  }

  async function request(path, options = {}) {
    const headers = {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    };

    const token = getToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    let response;
    try {
      response = await fetch(`/api${path}`, {
        ...options,
        headers
      });
    } catch (networkErr) {
      const err = new Error('Unable to connect to the server. Check your internet or server status.');
      err.isNetworkError = true;
      throw err;
    }

    let payload = {};
    try {
      payload = await response.json();
    } catch (_) {
      payload = {};
    }

    if (!response.ok) {
      if (response.status === 401 && typeof global.onAuthExpired === 'function') {
        global.onAuthExpired();
      }
      const err = new Error(payload.error || 'Request failed. Please try again.');
      err.status = response.status;
      err.errors = payload.errors || null;
      throw err;
    }

    return payload;
  }

  const Api = {
    getToken,
    setToken,
    auth: {
      register: (data) => request('/auth/register', { method: 'POST', body: JSON.stringify(data) }),
      login: (data) => request('/auth/login', { method: 'POST', body: JSON.stringify(data) }),
      me: () => request('/auth/me')
    },
    categories: {
      list: () => request('/categories'),
      create: (data) => request('/categories', { method: 'POST', body: JSON.stringify(data) }),
      remove: (id) => request(`/categories/${id}`, { method: 'DELETE' })
    },
    tasks: {
      list: (params = {}) => {
        const qs = new URLSearchParams();
        Object.entries(params).forEach(([k, v]) => {
          if (v !== undefined && v !== null && v !== '') {
            qs.set(k, String(v));
          }
        });
        return request(`/tasks?${qs.toString()}`);
      },
      dueReminders: () => request('/tasks/reminders/due'),
      create: (data) => request('/tasks', { method: 'POST', body: JSON.stringify(data) }),
      update: (id, data) => request(`/tasks/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
      toggle: (id) => request(`/tasks/${id}/toggle`, { method: 'PATCH' }),
      ackReminder: (id, snoozeMinutes = 0) =>
        request(`/tasks/${id}/reminder-ack`, {
          method: 'PATCH',
          body: JSON.stringify({ snooze_minutes: snoozeMinutes })
        }),
      remove: (id) => request(`/tasks/${id}`, { method: 'DELETE' }),
      clearCompleted: () => request('/tasks/completed/clear', { method: 'DELETE' })
    }
  };

  global.DoListApi = Api;
})(window);
