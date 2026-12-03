import http from 'node:http';
import { parse as parseUrl } from 'node:url';
import { loadEnvFile, getConfig } from './server/config.js';
import { createBlockchainService } from './server/blockchain.js';
import { createSimulationEngine } from './server/simulation.js';
import { createApiHandler } from './server/api.js';

loadEnvFile();

const isProduction =
  process.argv.includes('--prod') || process.env.NODE_ENV === 'production';

process.env.NODE_ENV = isProduction ? 'production' : 'development';

const config = getConfig();

const APP_PREPARE_TIMEOUT_MS = 120000;
const BLOCKCHAIN_INIT_TIMEOUT_MS = 90000;

function withStartupTimeout(promise, ms, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });

  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const { default: next } = await import('next');

// next.config.mjs selects `.next-dev` in development and `.next` in
// production. Mixing a production build with the custom dev server produced
// stale route manifests and 404 responses after `npm run build` followed by
// `npm run dev`.
const app = next({ dev: !isProduction, dir: process.cwd() });
const handle = app.getRequestHandler();

console.log('[startup] preparing Next.js...');
try {
  await withStartupTimeout(
    app.prepare(),
    APP_PREPARE_TIMEOUT_MS,
    `Next.js did not finish preparing within ${APP_PREPARE_TIMEOUT_MS / 1000}s.`,
  );
} catch (error) {
  console.error(`[server] startup failed: ${error.message}`);
  process.exit(1);
}

const blockchain = createBlockchainService(config);
const engine = createSimulationEngine({ config, blockchain });

console.log('[startup] initializing blockchain connection...');
try {
  await withStartupTimeout(
    engine.init(),
    BLOCKCHAIN_INIT_TIMEOUT_MS,
    `Blockchain initialization did not finish within ${BLOCKCHAIN_INIT_TIMEOUT_MS / 1000}s.`,
  );
} catch (error) {
  console.error(`[server] startup failed: ${error.message}`);
  process.exit(1);
}

const handleApi = createApiHandler(engine);

const server = http.createServer(async (req, res) => {
  const startedAt = Date.now();

  try {
    const url = new URL(
      req.url || '/',
      `http://${req.headers.host || 'localhost'}`,
    );

    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
      return;
    }

    await handle(req, res, parseUrl(req.url || '/', true));
  } catch (error) {
    console.error('[server] request failed:', error);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Internal server error');
    } else {
      res.destroy();
    }
  } finally {
    if (process.env.NODE_ENV === 'development' && Date.now() - startedAt > 1500) {
      console.log(`[slow] ${req.method} ${req.url} (${Date.now() - startedAt} ms)`);
    }
  }
});

const upgradeHandler =
  typeof app.getUpgradeHandler === 'function' ? app.getUpgradeHandler() : null;

if (upgradeHandler) {
  server.on('upgrade', (req, socket, head) => {
    upgradeHandler(req, socket, head);
  });
}

server.on('error', (error) => {
  console.error('[server] fatal:', error.message);
  if (error.code === 'EADDRINUSE') {
    console.error(
      `[server] port ${config.port} is already in use. Stop the existing server before running this command.`,
    );
  }
  process.exit(1);
});

server.listen(config.port, () => {
  const status = blockchain.getStatus();
  const mode =
    status.mode === 'connected'
      ? `blockchain connected · ${status.network} · ${status.contractAddress}`
      : status.mode === 'legacy'
        ? `legacy contract read-only · ${status.contractAddress} (deploy the household-wallet contract)`
        : status.mode === 'error'
          ? `blockchain unavailable · ${status.title || 'error'} · ${status.lastError} · execution disabled (no local-ledger fallback)`
          : 'simulation mode (no contract configured)';
  const workflow =
    engine.executionMode === 'automatic'
      ? 'automatic · Run simulation → each buyer wallet signs and pays the seller'
      : 'manual · Run simulation → each buyer wallet signs and pays the seller';

  console.log('');
  console.log('  SolarChain · P2P solar energy microgrid');
  console.log(`  Local:    http://localhost:${config.port}`);
  console.log(`  Mode:     ${mode}`);
  console.log(`  Workflow: ${workflow}`);
  console.log('');
});

function shutdown(signal) {
  console.log(`\n[server] ${signal} received, shutting down.`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
