(function (global) {
  let pollTimer = null;
  let notifiedIds = new Set();
  let activeReminders = [];
  let onActionCallback = null;

  function playChime() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const notes = [587.33, 880]; // D5 -> A5 pleasant chime
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + idx * 0.14 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.14 + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.14);
        osc.stop(ctx.currentTime + idx * 0.14 + 0.36);
      });
    } catch (_) {
      // Audio playback blocked before user gesture
    }
  }

  async function showBrowserNotification(task) {
    if (!('Notification' in window) || Notification.permission !== 'granted') {
      return;
    }

    const title = `Reminder: ${task.title}`;
    const body = task.description
      ? task.description.slice(0, 120)
      : task.due_time
        ? `Scheduled for ${task.due_date || 'today'} at ${task.due_time}`
        : 'Open Do List to complete or snooze this task.';

    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg && reg.showNotification) {
          await reg.showNotification(title, {
            body,
            icon: '/icons/icon-192.png',
            badge: '/icons/icon-192.png',
            tag: `dolist-task-${task.id}`,
            renotify: true
          });
          return;
        }
      }
      new Notification(title, { body, icon: '/icons/icon-192.png' });
    } catch (_) {
      // Fallback handled by in-app banner
    }
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function renderBanner() {
    const banner = document.getElementById('reminder-banner');
    if (!banner) return;

    if (activeReminders.length === 0) {
      banner.classList.add('hidden');
      banner.innerHTML = '';
      return;
    }

    banner.classList.remove('hidden');
    banner.innerHTML = activeReminders
      .map((t) => {
        const when = t.reminder_at ? new Date(t.reminder_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
        return `
          <div class="reminder-item-row" data-rem-id="${t.id}">
            <div class="reminder-item-text">
              <strong>🔔 ${escapeHtml(t.title)}</strong>
              <span>Reminder due${when ? ` at ${escapeHtml(when)}` : ''}${t.category_name ? ` • ${escapeHtml(t.category_name)}` : ''}</span>
            </div>
            <div class="reminder-actions">
              <button type="button" class="btn btn-primary btn-xs" data-rem-action="complete" data-id="${t.id}">Done</button>
              <button type="button" class="btn btn-secondary btn-xs" data-rem-action="snooze15" data-id="${t.id}">+15m</button>
              <button type="button" class="btn btn-secondary btn-xs" data-rem-action="snooze60" data-id="${t.id}">+1h</button>
              <button type="button" class="btn btn-ghost btn-xs" data-rem-action="dismiss" data-id="${t.id}">Dismiss</button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  async function checkNow() {
    if (!global.DoListApi.getToken()) return;
    try {
      const { reminders } = await global.DoListApi.tasks.dueReminders();
      activeReminders = reminders || [];
      renderBanner();

      let hasNew = false;
      for (const task of activeReminders) {
        if (!notifiedIds.has(task.id)) {
          notifiedIds.add(task.id);
          hasNew = true;
          showBrowserNotification(task);
        }
      }
      if (hasNew) {
        playChime();
      }
    } catch (_) {
      // Silent during background polling
    }
  }

  function bindBannerEvents() {
    const banner = document.getElementById('reminder-banner');
    if (!banner) return;
    banner.addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-rem-action]');
      if (!btn) return;
      const id = Number(btn.dataset.id);
      const action = btn.dataset.remAction;

      try {
        if (action === 'complete') {
          await global.DoListApi.tasks.toggle(id);
          notifiedIds.delete(id);
          if (onActionCallback) onActionCallback('Task completed!', 'success');
        } else if (action === 'snooze15') {
          await global.DoListApi.tasks.ackReminder(id, 15);
          notifiedIds.delete(id);
          if (onActionCallback) onActionCallback('Reminder snoozed for 15 minutes.', 'success');
        } else if (action === 'snooze60') {
          await global.DoListApi.tasks.ackReminder(id, 60);
          notifiedIds.delete(id);
          if (onActionCallback) onActionCallback('Reminder snoozed for 1 hour.', 'success');
        } else if (action === 'dismiss') {
          await global.DoListApi.tasks.ackReminder(id, 0);
          notifiedIds.delete(id);
          if (onActionCallback) onActionCallback('Reminder dismissed.', 'success');
        }
        await checkNow();
      } catch (err) {
        if (onActionCallback) onActionCallback(err.message, 'error');
      }
    });
  }

  function start(callback) {
    onActionCallback = callback;
    stop();
    checkNow();
    pollTimer = setInterval(checkNow, 20000);
  }

  function stop() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    activeReminders = [];
    notifiedIds.clear();
    renderBanner();
  }

  async function requestPermission() {
    if (!('Notification' in window)) {
      return 'unsupported';
    }
    if (Notification.permission === 'granted') {
      return 'granted';
    }
    return Notification.requestPermission();
  }

  function getPermissionStatus() {
    if (!('Notification' in window)) return 'unsupported';
    return Notification.permission;
  }

  document.addEventListener('DOMContentLoaded', bindBannerEvents);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkNow();
    }
  });

  global.DoListReminders = {
    start,
    stop,
    checkNow,
    requestPermission,
    getPermissionStatus
  };
})(window);
