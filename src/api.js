/**
 * Frontend API client — wrapper around fetch() for all backend endpoints.
 */

const BASE = '/api';
let redirectingToLogin = false;

function redirectToLogin() {
  if (redirectingToLogin) return;
  redirectingToLogin = true;
  const here = window.location.pathname + window.location.search;
  // Avoid bouncing on the login page itself.
  if (!here.startsWith('/login')) {
    window.location.replace('/login.html');
  }
}

async function fetchJSON(endpoint, options = {}) {
  try {
    const res = await fetch(`${BASE}${endpoint}`, {
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      ...options,
    });
    if (res.status === 401) {
      redirectToLogin();
      return null;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    console.error(`[API] ${endpoint} failed:`, err.message);
    return null;
  }
}

export const api = {
  authStatus: () => fetchJSON('/auth/status'),
  logout: () => fetchJSON('/logout', { method: 'POST' }),
  health: () => fetchJSON('/health'),
  status: () => fetchJSON('/status'),
  systemHistory: (range = '1h') =>
    fetchJSON(`/system/history?range=${encodeURIComponent(range)}`),
  traffic: () => fetchJSON('/traffic'),
  trafficHistory: (range = '1h', iface = '') =>
    fetchJSON(
      `/traffic/history?range=${encodeURIComponent(range)}${
        iface ? `&interface=${encodeURIComponent(iface)}` : ''
      }`
    ),
  devices: () => fetchJSON('/devices'),
  topDevices: (range = '24h') =>
    fetchJSON(`/devices/top?range=${encodeURIComponent(range)}`),
  wireless: () => fetchJSON('/wireless'),
  storage: () => fetchJSON('/storage'),
  connections: () => fetchJSON('/connections'),
  getSettings: () => fetchJSON('/settings'),
  saveSettings: (data) =>
    fetchJSON('/settings', { method: 'POST', body: JSON.stringify(data) }),
};
