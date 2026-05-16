import crypto from 'node:crypto';

const DASHBOARD_PASSWORD = process.env.DASHBOARD_PASSWORD || '';
const AUTH_ENABLED = DASHBOARD_PASSWORD.length > 0;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const COOKIE_NAME = 'owrt_session';

const sessions = new Map();

function pruneExpired() {
  const now = Date.now();
  for (const [token, expiresAt] of sessions) {
    if (expiresAt < now) sessions.delete(token);
  }
}

function createSession() {
  pruneExpired();
  const token = crypto.randomBytes(32).toString('base64url');
  sessions.set(token, Date.now() + SESSION_TTL_MS);
  return token;
}

function destroySession(token) {
  if (token) sessions.delete(token);
}

function isValidSession(token) {
  if (!token) return false;
  pruneExpired();
  return sessions.has(token);
}

function parseCookie(req, name) {
  const cookie = req.headers.cookie || '';
  for (const part of cookie.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    if (k === name) return part.slice(eq + 1).trim();
  }
  return null;
}

function constantTimeEqual(a, b) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const PUBLIC_PATHS = new Set(['/login', '/logout', '/auth/status', '/health']);

export function authEnabled() {
  return AUTH_ENABLED;
}

export function authMiddleware(req, res, next) {
  if (!AUTH_ENABLED) return next();
  if (PUBLIC_PATHS.has(req.path)) return next();
  const token = parseCookie(req, COOKIE_NAME);
  if (!isValidSession(token)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
}

export function loginHandler(req, res) {
  if (!AUTH_ENABLED) {
    return res.status(400).json({ error: 'Authentication is not configured' });
  }
  const submitted = String(req.body?.password ?? '');
  if (!submitted || !constantTimeEqual(submitted, DASHBOARD_PASSWORD)) {
    return res.status(401).json({ error: 'Invalid password' });
  }
  const token = createSession();
  const cookie = [
    `${COOKIE_NAME}=${token}`,
    'HttpOnly',
    'SameSite=Strict',
    'Path=/',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (req.secure) cookie.push('Secure');
  res.setHeader('Set-Cookie', cookie.join('; '));
  res.json({ success: true });
}

export function logoutHandler(req, res) {
  const token = parseCookie(req, COOKIE_NAME);
  destroySession(token);
  res.setHeader(
    'Set-Cookie',
    `${COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`
  );
  res.json({ success: true });
}

export function authStatusHandler(req, res) {
  const token = parseCookie(req, COOKIE_NAME);
  res.json({
    authRequired: AUTH_ENABLED,
    authenticated: AUTH_ENABLED ? isValidSession(token) : true,
  });
}
