/**
 * OpenWRT Monitor — Main entry point.
 * Initializes the dashboard, widget manager, and settings.
 */

// Third-party libraries — bundled locally by Vite (no CDN dependency).
// Exposed as globals so the existing widget code can keep referencing
// `GridStack` and `Chart` directly.
import { GridStack } from 'gridstack';
import 'gridstack/dist/gridstack.min.css';
import Chart from 'chart.js/auto';
window.GridStack = GridStack;
window.Chart = Chart;

import { initWidgetManager } from './components/widget-manager.js';
import { initSettingsPanel, initThemeToggle } from './components/settings-panel.js';

/**
 * Last-resort failure surface: never leave the user staring at an infinite
 * "Loading data..." spinner. Turns the global loader into an error message.
 */
function showFatalError(message) {
  const loader = document.getElementById('global-loader');
  if (!loader) return;
  const spinner = loader.querySelector('.spinner');
  const text = loader.querySelector('.loading-text');
  if (spinner) spinner.style.display = 'none';
  if (text) text.textContent = message;
}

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

  try {
    // Widget grid
    initWidgetManager();

    // Settings panel
    initSettingsPanel();
  } catch (err) {
    console.error('[Main] Dashboard initialization failed:', err);
    showFatalError('Dashboard failed to load. Check the browser console for details.');
    return;
  }

  // Register service worker for PWA
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .register('/sw.js')
      .then(() => console.log('[PWA] Service worker registered'))
      .catch((err) => console.warn('[PWA] SW registration failed:', err));
  }
});
