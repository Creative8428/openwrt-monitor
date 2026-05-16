/**
 * OpenWRT Monitor — Main entry point.
 * Initializes the dashboard, widget manager, and settings.
 */

import { initWidgetManager } from './components/widget-manager.js';
import { initSettingsPanel, initThemeToggle } from './components/settings-panel.js';

async function ensureAuthenticated() {
  try {
    const res = await fetch('/api/auth/status', { credentials: 'same-origin' });
    if (!res.ok) return true; // Backend unreachable — let the dashboard attempt to load and surface errors.
    const data = await res.json();
    if (data.authRequired && !data.authenticated) {
      window.location.replace('/login.html');
      return false;
    }
    return true;
  } catch {
    return true;
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  // Theme (load first to avoid flash)
  initThemeToggle();

  if (!(await ensureAuthenticated())) return;

  // Widget grid
  initWidgetManager();

  // Settings panel
  initSettingsPanel();

  // Register service worker for PWA
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .register('/sw.js')
      .then(() => console.log('[PWA] Service worker registered'))
      .catch((err) => console.warn('[PWA] SW registration failed:', err));
  }
});
