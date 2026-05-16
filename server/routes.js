import { Router } from 'express';
import {
  getLatestSystem,
  getSystemHistory,
  getLatestTraffic,
  getTrafficHistory,
  getLatestDevices,
  getTopDevices,
  getSettings,
  saveSettings,
} from './database.js';
import { getLatestSnapshot, setPollingInterval } from './poller.js';
import {
  authMiddleware,
  loginHandler,
  logoutHandler,
  authStatusHandler,
} from './auth.js';

const router = Router();

// ─── Auth gate (applies to everything below) ─────────────────────────
router.use(authMiddleware);

// ─── Public auth endpoints ───────────────────────────────────────────
router.post('/login', loginHandler);
router.post('/logout', logoutHandler);
router.get('/auth/status', authStatusHandler);

// ─── Validation helpers ──────────────────────────────────────────────
const VALID_RANGES = new Set(['1h', '6h', '24h', '7d', '30d']);
const VALID_THEMES = new Set(['dark', 'light']);
const IFACE_PATTERN = /^[A-Za-z0-9._-]{1,32}$/;
const MAX_LAYOUT_JSON_BYTES = 8 * 1024; // 8 KB ceiling for layout payloads

function parseRange(rangeStr) {
  const ranges = {
    '1h': 60 * 60 * 1000,
    '6h': 6 * 60 * 60 * 1000,
    '24h': 24 * 60 * 60 * 1000,
    '7d': 7 * 24 * 60 * 60 * 1000,
    '30d': 30 * 24 * 60 * 60 * 1000,
  };
  const key = VALID_RANGES.has(rangeStr) ? rangeStr : '1h';
  return ranges[key];
}

function sanitizeInterface(raw) {
  if (raw == null) return null;
  const str = String(raw);
  return IFACE_PATTERN.test(str) ? str : null;
}

// ─── Health check ────────────────────────────────────────────────────
router.get('/health', (req, res) => {
  const snapshot = getLatestSnapshot();
  res.json({
    status: 'ok',
    routerConnected: !!snapshot,
    lastPoll: snapshot?.timestamp || null,
    uptime: process.uptime(),
  });
});

// ─── Current system status ───────────────────────────────────────────
router.get('/status', (req, res) => {
  const snapshot = getLatestSnapshot();
  if (!snapshot) {
    return res.json({ status: 'waiting', message: 'Waiting for first data poll...' });
  }

  res.json({
    timestamp: snapshot.timestamp,
    cpu: snapshot.cpu,
    memory: snapshot.memory,
    loadUptime: snapshot.loadUptime,
    temperature: snapshot.temperature,
    conntrack: snapshot.conntrack,
    storage: snapshot.storage,
  });
});

// ─── System history ──────────────────────────────────────────────────
router.get('/system/history', (req, res) => {
  const range = parseRange(req.query.range);
  const history = getSystemHistory(range);
  const result = downsample(history, 500);
  res.json(result);
});

// ─── Current traffic ─────────────────────────────────────────────────
router.get('/traffic', (req, res) => {
  const traffic = getLatestTraffic();
  res.json(traffic);
});

// ─── Traffic history ─────────────────────────────────────────────────
router.get('/traffic/history', (req, res) => {
  const range = parseRange(req.query.range);
  const iface = sanitizeInterface(req.query.interface);
  const history = getTrafficHistory(range, iface);
  const result = downsample(history, 500);
  res.json(result);
});

// ─── Connected devices ──────────────────────────────────────────────
router.get('/devices', (req, res) => {
  const snapshot = getLatestSnapshot();
  const devices = getLatestDevices();

  const leases = snapshot?.leases || [];
  const wireless = snapshot?.wireless || [];

  const wirelessMap = new Map();
  for (const client of wireless) {
    wirelessMap.set(client.mac?.toUpperCase(), client);
  }

  const enriched = leases.map((lease) => {
    const wClient = wirelessMap.get(lease.mac?.toUpperCase());
    return {
      ...lease,
      signal: wClient?.signal ?? null,
      rxRate: wClient?.rxRate ?? null,
      txRate: wClient?.txRate ?? null,
      wifiInterface: wClient?.interface ?? null,
      isWireless: !!wClient,
    };
  });

  res.json(enriched);
});

// ─── Top devices by activity ─────────────────────────────────────────
router.get('/devices/top', (req, res) => {
  const range = parseRange(req.query.range || '24h');
  const top = getTopDevices(range, 10);
  res.json(top);
});

// ─── Wireless clients ───────────────────────────────────────────────
router.get('/wireless', (req, res) => {
  const snapshot = getLatestSnapshot();
  res.json(snapshot?.wireless || []);
});

// ─── Storage ─────────────────────────────────────────────────────────
router.get('/storage', (req, res) => {
  const snapshot = getLatestSnapshot();
  res.json(snapshot?.storage || []);
});

// ─── Connections ─────────────────────────────────────────────────────
router.get('/connections', (req, res) => {
  const snapshot = getLatestSnapshot();
  res.json(snapshot?.conntrack || { current: 0, max: 0 });
});

// ─── Settings ────────────────────────────────────────────────────────
router.get('/settings', (req, res) => {
  const settings = getSettings();
  res.json({
    ...settings,
    router_ip: process.env.ROUTER_IP || 'Unknown',
  });
});

router.post('/settings', (req, res) => {
  const body = req.body || {};
  const errors = [];

  let theme = body.theme;
  if (theme !== undefined && !VALID_THEMES.has(theme)) {
    errors.push('theme must be "dark" or "light"');
    theme = undefined;
  }

  let interval = body.poll_interval;
  if (interval !== undefined) {
    interval = parseInt(interval, 10);
    if (!Number.isFinite(interval) || interval < 5 || interval > 300) {
      errors.push('poll_interval must be an integer between 5 and 300');
      interval = undefined;
    }
  }

  let layoutJson = body.layout_json;
  if (layoutJson !== undefined && layoutJson !== null) {
    if (typeof layoutJson !== 'string') {
      errors.push('layout_json must be a string');
      layoutJson = undefined;
    } else if (Buffer.byteLength(layoutJson, 'utf8') > MAX_LAYOUT_JSON_BYTES) {
      errors.push(`layout_json exceeds ${MAX_LAYOUT_JSON_BYTES}-byte limit`);
      layoutJson = undefined;
    } else {
      try {
        JSON.parse(layoutJson);
      } catch {
        errors.push('layout_json must be valid JSON');
        layoutJson = undefined;
      }
    }
  }

  if (errors.length > 0) {
    return res.status(400).json({ success: false, errors });
  }

  saveSettings({ theme, poll_interval: interval, layout_json: layoutJson });

  if (interval !== undefined) {
    setPollingInterval(interval);
  }

  res.json({ success: true });
});

// ─── Utility: Downsample an array to max N points ───────────────────
function downsample(data, maxPoints) {
  if (data.length <= maxPoints) return data;

  const step = Math.ceil(data.length / maxPoints);
  const result = [];
  for (let i = 0; i < data.length; i += step) {
    result.push(data[i]);
  }
  if (result[result.length - 1] !== data[data.length - 1]) {
    result.push(data[data.length - 1]);
  }
  return result;
}

export default router;
