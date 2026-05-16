import 'dotenv/config';

import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { initDatabase, closeDatabase } from './database.js';
import { LuciClient } from './luci-client.js';
import { startPolling, stopPolling } from './poller.js';
import apiRoutes from './routes.js';
import { securityHeaders } from './security-headers.js';
import { authEnabled } from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = parseInt(process.env.PORT || '3000', 10);
const isProduction = process.env.NODE_ENV === 'production';

const ALLOW_INSECURE_TLS = process.env.ROUTER_ALLOW_INSECURE_TLS === 'true';

const DEFAULT_HOST = authEnabled() ? '0.0.0.0' : '127.0.0.1';
const HOST = process.env.HOST || DEFAULT_HOST;

const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 'loopback');

app.use(securityHeaders);
app.use(express.json({ limit: '32kb' }));

app.use('/api', apiRoutes);

if (isProduction) {
  const distPath = path.join(__dirname, '..', 'dist');
  app.use(express.static(distPath, { index: false }));
  app.get('*', (req, res) => {
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

console.log('[Server] Initializing database...');
initDatabase();

const routerIp = process.env.ROUTER_IP || '192.168.1.1';
const routerUser = process.env.ROUTER_USERNAME || 'root';
const routerPass = process.env.ROUTER_PASSWORD || '';
const pollInterval = parseInt(process.env.POLL_INTERVAL_SECONDS || '10', 10);

if (!routerPass) {
  console.warn(
    '[Server] WARNING: ROUTER_PASSWORD is empty. Authentication to the router will likely fail.'
  );
}

if (!authEnabled()) {
  console.warn(
    '[Server] WARNING: DASHBOARD_PASSWORD is not set — the dashboard is UNAUTHENTICATED.'
  );
  console.warn(
    '[Server]          Binding to localhost only. Set DASHBOARD_PASSWORD and HOST=0.0.0.0 to expose on the LAN.'
  );
} else {
  console.log('[Server] Dashboard authentication is enabled.');
}

if (ALLOW_INSECURE_TLS) {
  console.warn(
    '[Server] WARNING: ROUTER_ALLOW_INSECURE_TLS=true — TLS certificate verification disabled for router connection only.'
  );
}

const luciClient = new LuciClient(routerIp, routerUser, routerPass, {
  allowInsecureTls: ALLOW_INSECURE_TLS,
});

async function start() {
  try {
    console.log(`[Server] Connecting to router at ${routerIp}...`);
    await luciClient.login();
    console.log('[Server] Router connection successful!');
  } catch (err) {
    console.warn(
      `[Server] Could not connect to router: ${err.message}. Will retry on next poll cycle.`
    );
  }

  startPolling(luciClient, pollInterval);

  app.listen(PORT, HOST, () => {
    console.log(`[Server] Running on http://${HOST}:${PORT}`);
    if (!isProduction) {
      console.log(`[Server] Frontend dev server: http://localhost:5173`);
    }
  });
}

process.on('SIGINT', () => {
  console.log('\n[Server] Shutting down...');
  stopPolling();
  closeDatabase();
  process.exit(0);
});

process.on('SIGTERM', () => {
  stopPolling();
  closeDatabase();
  process.exit(0);
});

start();
