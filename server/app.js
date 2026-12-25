import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import { createAuth } from './auth.js';
import { createAdmin } from './admin.js';
import { createMarket } from './market/index.js';
import { createPortfolio } from './portfolio.js';
import { createVault } from './crypto.js';
import { settingsStore } from './db.js';
import { DIST } from './config.js';
import { describeError, HttpError } from './http.js';

export function createApp({ db, config, fetchImpl = fetch, log = console, distDir = DIST }) {
  const settings = settingsStore(db);
  const vault = createVault(config.secret);
  const market = createMarket({ db, settings, config, fetchImpl, log });
  const auth = createAuth({ db, settings, config, vault, fetchImpl });
  const portfolio = createPortfolio({ db, market, config, log });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.set('query parser', 'simple');

  app.use(
    helmet({
      contentSecurityPolicy: config.dev
        ? false
        : {
            useDefaults: false,
            directives: {
              defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'"], styleSrcAttr: ["'unsafe-inline'"], imgSrc: ["'self'", 'data:'],
              fontSrc: ["'self'"], connectSrc: ["'self'"], objectSrc: ["'none'"], baseUri: ["'self'"], formAction: ["'self'"], frameAncestors: ["'none'"],
            },
          },
      referrerPolicy: { policy: 'same-origin' },
    }),
  );

  app.get('/healthz', (req, res) => {
    db.get('SELECT 1 AS ok');
    res.json({ ok: true });
  });

  const api = express.Router();
  api.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-App-Build': config.buildId });
    // Browsers cannot add this header cross-site without a CORS preflight, which this server never grants.
    if (!['GET', 'HEAD'].includes(req.method) && req.get('X-Requested-With') !== 'investoracker') {
      throw new HttpError(403, 'CSRF', 'Request blocked');
    }
    next();
  });
  const smallBody = express.json({ limit: '50kb' });
  const importBody = express.json({ limit: '600kb' });
  api.use((req, res, next) => (/^\/instruments\/\d+\/prices$/.test(req.path) ? importBody : smallBody)(req, res, next));
  api.use((req, res, next) => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) req.body = {};
    next();
  });
  api.use(auth.loadSession);

  api.get('/config', (req, res) => {
    res.json({
      version: config.version,
      releaseDate: config.releaseDate ?? null,
      buildId: config.buildId,
      landingEnabled: settings.get('landing_enabled', '1') === '1',
      googleEnabled: auth.googleEnabled(),
      firstRun: !db.get('SELECT 1 FROM users LIMIT 1'),
      setupCodeRequired: Boolean(config.setupCode),
    });
  });
  api.get('/version', (req, res) => res.json({ version: config.version, buildId: config.buildId }));
  api.use('/auth', auth.router);
  api.use('/admin', auth.requireAdmin, createAdmin({ db, settings, vault, auth, config, portfolio, market, log }));
  api.use(auth.requireActive, portfolio.router);
  api.use(() => {
    throw new HttpError(404, 'NOT_FOUND', 'Not found');
  });
  app.use('/api', api);

  // Hashed assets never change; everything else is revalidated so a deployment is picked up on the next request.
  function serveClient() {
    // The photo reader is WebAssembly in its own worker. Only that worker may compile it; pages keep the strict policy.
    const setHeaders = (res, file) => {
      if (/^worker\.min-/.test(path.basename(file))) res.set('Content-Security-Policy', "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'");
    };
    app.use('/assets', express.static(path.join(distDir, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false, setHeaders }));
    app.use(express.static(distDir, { index: false, setHeaders: (res) => res.set('Cache-Control', 'no-cache') }));
    app.get('/{*path}', (req, res) => {
      res.set('Cache-Control', 'no-store');
      res.sendFile('index.html', { root: distDir, cacheControl: false });
    });
  }

  function handleErrors() {
    app.use((error, req, res, next) => {
      if (res.headersSent) return next(error);
      const { status, body } = describeError(error, log);
      res.set('Cache-Control', 'no-store').status(status).json(body);
    });
  }

  return { app, market, portfolio, settings, vault, serveClient, handleErrors };
}
