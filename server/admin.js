import express from 'express';
import { nested, track } from '../shared/progress.js';
import { addDuration, badRequest, email, HttpError, integer, notFound, oneOf, password, text, withProgress } from './http.js';
import { hashPassword, newLicenseKey, normalizeKey, sha256 } from './crypto.js';
import { publicUser } from './auth.js';

const UNITS = ['day', 'week', 'month', 'year'];

export function createAdmin({ db, settings, vault, auth, config, portfolio, market, log = console }) {
  const router = express.Router();
  const now = () => new Date().toISOString();

  // Administrators cannot edit their own access, which also guarantees that one working administrator always remains.
  function target(req) {
    const id = integer(req.params.id, 'User');
    if (id === req.user.id) throw badRequest('You cannot change your own access here. Ask another administrator.', 'SELF_CHANGE');
    const user = db.get('SELECT * FROM users WHERE id = ?', id);
    if (!user) throw notFound('That user does not exist');
    return user;
  }

  function readExpiry(value) {
    if (value === null || value === '' || value === undefined) return null;
    const time = Date.parse(value);
    if (typeof value !== 'string' || !Number.isFinite(time) || time > Date.parse('2200-01-01')) throw badRequest('Enter a valid expiration date');
    return new Date(time).toISOString();
  }

  const readDuration = (body) => ({
    amount: integer(body.amount, 'Duration', { min: 1, max: 1000 }),
    unit: oneOf(body.unit, 'Unit', UNITS),
  });
  const show = (id) => publicUser(db.get('SELECT * FROM users WHERE id = ?', id));

  router.get('/users', (req, res) => {
    res.json(db.all("SELECT * FROM users ORDER BY status = 'active', created_at").map(publicUser));
  });

  router.post('/users', async (req, res) => {
    const address = email(req.body.email);
    const name = text(req.body.name, 'Name', { max: 80 });
    const role = oneOf(req.body.role ?? 'user', 'Role', ['admin', 'user']);
    const expiresAt = role === 'admin' ? null : readExpiry(req.body.expiresAt);
    const passwordHash = await hashPassword(password(req.body.password));
    if (db.get('SELECT 1 FROM users WHERE email = ?', address)) throw new HttpError(409, 'EMAIL_TAKEN', 'An account with this email already exists');
    const { lastInsertRowid } = db.run(
      "INSERT INTO users (email, name, password_hash, role, status, expires_at, must_change_password, created_at) VALUES (?, ?, ?, ?, 'active', ?, 1, ?)",
      address, name, passwordHash, role, expiresAt, now(),
    );
    res.status(201).json(show(Number(lastInsertRowid)));
  });

  router.patch('/users/:id', (req, res) => {
    const user = target(req);
    const role = req.body.role === undefined ? user.role : oneOf(req.body.role, 'Role', ['admin', 'user']);
    const status = req.body.status === undefined ? user.status : oneOf(req.body.status, 'Status', ['active', 'pending']);
    const name = req.body.name === undefined ? user.name : text(req.body.name, 'Name', { max: 80 });
    const expiresAt = role === 'admin' ? null : req.body.expiresAt === undefined ? user.expires_at : readExpiry(req.body.expiresAt);
    db.run('UPDATE users SET name = ?, role = ?, status = ?, expires_at = ? WHERE id = ?', name, role, status, expiresAt, user.id);
    res.json(show(user.id));
  });

  router.post('/users/:id/renew', (req, res) => {
    const user = target(req);
    if (user.role === 'admin') throw badRequest('Administrator accounts do not expire');
    const { amount, unit } = readDuration(req.body);
    const base = Math.max(Date.now(), user.expires_at ? Date.parse(user.expires_at) : 0);
    db.run('UPDATE users SET expires_at = ? WHERE id = ?', addDuration(base, amount, unit), user.id);
    res.json(show(user.id));
  });

  router.post('/users/:id/reset-password', async (req, res) => {
    const user = target(req);
    const passwordHash = await hashPassword(password(req.body.password));
    db.tx(() => {
      db.run('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?', passwordHash, user.id);
      db.run('DELETE FROM sessions WHERE user_id = ?', user.id);
    });
    res.json(show(user.id));
  });

  router.post('/users/:id/reset-2fa', (req, res) => {
    const user = target(req);
    db.tx(() => {
      db.run('UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_last_step = 0 WHERE id = ?', user.id);
      db.run('DELETE FROM recovery_codes WHERE user_id = ?', user.id);
      db.run('DELETE FROM sessions WHERE user_id = ?', user.id);
    });
    res.json(show(user.id));
  });

  router.delete('/users/:id', (req, res) => {
    db.run('DELETE FROM users WHERE id = ?', target(req).id);
    res.json({ ok: true });
  });

  const licenseView = (row) => ({
    id: row.id,
    key: vault.open(row.key_enc),
    amount: row.amount,
    unit: row.unit,
    note: row.note,
    createdAt: row.created_at,
    redeemedBy: row.redeemed_by,
    redeemedAt: row.redeemed_at,
    revokedAt: row.revoked_at,
    state: row.redeemed_at ? 'used' : row.revoked_at ? 'revoked' : 'available',
  });

  router.get('/licenses', (req, res) => {
    res.json(db.all('SELECT * FROM licenses ORDER BY id DESC').map(licenseView));
  });

  router.post('/licenses', (req, res) => {
    const { amount, unit } = readDuration(req.body);
    const count = integer(req.body.count ?? 1, 'Number of keys', { min: 1, max: 100 });
    const note = text(req.body.note, 'Note', { min: 0, max: 120 });
    const created = db.tx(() =>
      Array.from({ length: count }, () => {
        const key = newLicenseKey();
        const { lastInsertRowid } = db.run(
          'INSERT INTO licenses (key_hash, key_enc, amount, unit, note, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          sha256(normalizeKey(key)), vault.seal(key), amount, unit, note, now(),
        );
        return licenseView(db.get('SELECT * FROM licenses WHERE id = ?', lastInsertRowid));
      }),
    );
    res.status(201).json(created);
  });

  router.post('/licenses/:id/revoke', (req, res) => {
    const { changes } = db.run('UPDATE licenses SET revoked_at = ? WHERE id = ? AND redeemed_at IS NULL AND revoked_at IS NULL', now(), integer(req.params.id, 'License'));
    if (!changes) throw badRequest('Only an unused key can be revoked');
    res.json({ ok: true });
  });

  function settingsView(req) {
    const synced = db.get('SELECT MAX(synced_at) AS at, SUM(error IS NOT NULL) AS failing FROM series_meta');
    const failing = db.all('SELECT series, error FROM series_meta WHERE error IS NOT NULL LIMIT 5');
    const feed = (label, at, error, detail) => ({ label, at, error, detail });
    return {
      landingEnabled: settings.get('landing_enabled', '1') === '1',
      googleClientId: settings.get('google_client_id', ''),
      googleSecretSet: Boolean(settings.get('google_client_secret')),
      googleRedirectUri: auth.redirectUri(req),
      refreshMinutes: config.refreshMinutes,
      feeds: [
        feed('CSX prices, companiesmarketcap.com', settings.get('marketcap_synced_at'), settings.get('marketcap_error'), 'Current prices and month-end history'),
        feed('CSX exact closes, open data portal', settings.get('csx_synced_at'), settings.get('csx_error'), 'Official closes, published with a delay'),
        feed('Held stocks, funds and coins', synced?.at, failing.map((row) => `${row.series}: ${row.error}`).join('; ') || null, `${db.get('SELECT COUNT(*) AS n FROM series_meta').n} price series`),
        feed('US stock and ETF list', settings.get('catalog_us_at'), settings.get('catalog_us_error'), `${db.get("SELECT COUNT(*) AS n FROM instruments WHERE platform = 'moomoo'").n.toLocaleString('en-US')} listings`),
        feed('Tokyo stock list', settings.get('catalog_japan_at'), settings.get('catalog_japan_error'), `${db.get("SELECT COUNT(*) AS n FROM instruments WHERE platform = 'moomoo' AND currency = 'JPY'").n.toLocaleString('en-US')} listings`),
        feed('Moomoo Japan fund list', settings.get('catalog_funds_at'), settings.get('catalog_funds_error'), `${db.get("SELECT COUNT(*) AS n FROM instruments WHERE platform = 'moomoo' AND type = 'Mutual fund' AND currency = 'JPY' AND active = 1").n.toLocaleString('en-US')} funds`),
        feed('Binance coin list', settings.get('catalog_binance_at'), settings.get('catalog_binance_error'), `${db.get("SELECT COUNT(*) AS n FROM instruments WHERE platform = 'binance' AND active = 1").n} coins`),
        feed('USD/JPY exchange rate', db.get("SELECT MAX(date) AS d FROM fx_rates WHERE currency = 'JPY'")?.d ?? null, null, market.fx.perUsd('JPY') ? `${market.fx.perUsd('JPY').toFixed(2)} yen per dollar` : 'Not collected yet'),
        feed('USD/KHR exchange rate', db.get("SELECT MAX(date) AS d FROM fx_rates WHERE currency = 'KHR'")?.d ?? null, null, market.fx.perUsd('KHR') ? `${market.fx.perUsd('KHR').toLocaleString('en-US')} riel per dollar` : 'Not collected yet'),
      ],
    };
  }

  router.get('/settings', (req, res) => res.json(settingsView(req)));

  router.put('/settings', (req, res) => {
    const { landingEnabled, googleClientId, googleClientSecret } = req.body;
    db.tx(() => {
      if (landingEnabled !== undefined) {
        if (typeof landingEnabled !== 'boolean') throw badRequest('Landing page must be on or off');
        settings.set('landing_enabled', landingEnabled ? '1' : '0');
      }
      if (googleClientId !== undefined) {
        const id = text(googleClientId, 'Google client ID', { min: 0, max: 200 });
        if (id && !/^[\w.-]+\.apps\.googleusercontent\.com$/.test(id)) throw badRequest('The Google client ID should end with .apps.googleusercontent.com');
        if (id) settings.set('google_client_id', id);
        else {
          settings.remove('google_client_id');
          settings.remove('google_client_secret');
        }
      }
      if (googleClientSecret) settings.set('google_client_secret', vault.seal(text(googleClientSecret, 'Google client secret', { max: 200 })));
    });
    res.json(settingsView(req));
  });

  router.post('/feeds/refresh', withProgress(async (req, onProgress) => {
    await track(
      [
        { label: 'Reading the stock and coin lists', weight: 2, run: (report) => market.refreshCatalog({ force: true, onProgress: nested(report) }) },
        { label: 'Collecting prices', weight: 3, run: (report) => portfolio.refreshAll({ onProgress: nested(report) }) },
      ],
      onProgress,
    );
    return { body: settingsView(req) };
  }, log));

  return router;
}
