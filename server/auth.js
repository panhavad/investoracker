import crypto from 'node:crypto';
import express from 'express';
import QRCode from 'qrcode';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { addDuration, badRequest, email, HttpError, password, text } from './http.js';
import { hashPassword, newRecoveryCode, newTotpSecret, normalizeKey, randomToken, sha256, totpStep, verifyPassword, verifyTotp } from './crypto.js';

const COOKIE = 'iv_session';
const GOOGLE_COOKIE = 'iv_google';
const SESSION_DAYS = 14;
const MAX_2FA_ATTEMPTS = 5;
const MAX_FAILURES = 10;
const MAX_ACCOUNT_FAILURES = 100;
const FAILURE_WINDOW = 15 * 60_000;

export function readCookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

export const isExpired = (user) => user.role !== 'admin' && Boolean(user.expires_at) && Date.parse(user.expires_at) <= Date.now();

export function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    status: user.status,
    expiresAt: user.role === 'admin' ? null : user.expires_at,
    expired: isExpired(user),
    twoFactor: Boolean(user.totp_secret),
    google: Boolean(user.google_sub),
    hasPassword: Boolean(user.password_hash),
    mustChangePassword: Boolean(user.must_change_password),
    tourDone: Boolean(user.tour_done),
    createdAt: user.created_at,
    lastLoginAt: user.last_login_at,
  };
}

export function createAuth({ db, settings, config, vault, fetchImpl = fetch }) {
  const router = express.Router();
  const now = () => new Date().toISOString();
  const userById = (id) => db.get('SELECT * FROM users WHERE id = ?', id);

  const limited = (limit, windowMs) =>
    rateLimit({
      windowMs, limit, standardHeaders: 'draft-8', legacyHeaders: false, skip: () => !config.rateLimits,
      handler: () => {
        throw new HttpError(429, 'RATE_LIMITED', 'Too many attempts. Wait a few minutes and try again.');
      },
    });
  const loginLimit = limited(30, 15 * 60_000);
  const registerLimit = limited(10, 60 * 60_000);
  const sensitiveLimit = limited(20, 15 * 60_000);

  const failures = new Map();
  function assertNotLocked(key, limit = MAX_FAILURES) {
    const entry = failures.get(key);
    if (entry && entry.count >= limit && Date.now() - entry.first < FAILURE_WINDOW) {
      throw new HttpError(429, 'ACCOUNT_LOCKED', 'Too many failed attempts for this account. Try again in 15 minutes.');
    }
  }
  function recordFailure(key) {
    const entry = failures.get(key);
    if (!entry || Date.now() - entry.first >= FAILURE_WINDOW) {
      failures.delete(key);
      if (failures.size >= 20_000) failures.delete(failures.keys().next().value);
      failures.set(key, { count: 1, first: Date.now() });
    } else entry.count += 1;
  }

  // The strict limit is per account and address, so a stranger cannot lock the owner out from elsewhere. The higher
  // account-wide limit stops guessing spread over many addresses. Attempts are counted before the slow password check,
  // otherwise parallel requests would all pass; the returned function takes the attempt back after a success.
  function reserveLogin(address, req) {
    const wide = `login:${address}`;
    const local = `${wide}|${ipKeyGenerator(req.ip || '', 56)}`;
    assertNotLocked(local);
    assertNotLocked(wide, MAX_ACCOUNT_FAILURES);
    recordFailure(local);
    recordFailure(wide);
    return () => {
      failures.delete(local);
      const entry = failures.get(wide);
      if (entry) entry.count -= 1;
    };
  }
  const cookieOptions = (req, extra = {}) => ({ httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/', ...extra });

  function startSession(req, res, user, stage) {
    const previous = readCookie(req, COOKIE);
    const token = randomToken();
    const lifetime = stage === '2fa' ? 10 * 60_000 : SESSION_DAYS * 86_400_000;
    db.tx(() => {
      if (previous) db.run('DELETE FROM sessions WHERE id_hash = ?', sha256(previous));
      db.run('DELETE FROM sessions WHERE expires_at < ?', now());
      db.run('INSERT INTO sessions (id_hash, user_id, stage, created_at, expires_at) VALUES (?, ?, ?, ?, ?)', sha256(token), user.id, stage, now(), new Date(Date.now() + lifetime).toISOString());
      if (stage === 'full') db.run('UPDATE users SET last_login_at = ? WHERE id = ?', now(), user.id);
    });
    res.cookie(COOKIE, token, cookieOptions(req, { maxAge: lifetime }));
  }

  const endOtherSessions = (user, req) => db.run('DELETE FROM sessions WHERE user_id = ? AND id_hash <> ?', user.id, req.session.id_hash);

  function loadSession(req, res, next) {
    const token = readCookie(req, COOKIE);
    if (token) {
      const session = db.get('SELECT * FROM sessions WHERE id_hash = ? AND expires_at > ?', sha256(token), now());
      if (session) {
        req.session = session;
        const user = userById(session.user_id);
        if (session.stage === 'full') req.user = user;
        else req.pendingUser = user;
      }
    }
    next();
  }

  function requireUser(req, res, next) {
    if (!req.user) throw new HttpError(401, 'SIGNED_OUT', 'Sign in to continue');
    next();
  }

  function assertUsable(user, { allowPasswordChange = false } = {}) {
    if (user.status !== 'active') throw new HttpError(403, 'ACCOUNT_PENDING', 'An administrator has to approve this account first');
    if (isExpired(user)) throw new HttpError(403, 'ACCOUNT_EXPIRED', 'This account has expired. Enter a license key to reactivate it.');
    if (user.must_change_password && !allowPasswordChange) throw new HttpError(403, 'PASSWORD_CHANGE_REQUIRED', 'Choose a new password to continue');
  }

  function requireActive(req, res, next) {
    if (!req.user) throw new HttpError(401, 'SIGNED_OUT', 'Sign in to continue');
    assertUsable(req.user);
    next();
  }

  function requireAdmin(req, res, next) {
    requireActive(req, res, () => {
      if (req.user.role !== 'admin') throw new HttpError(403, 'ADMIN_ONLY', 'Only an administrator can do this');
      next();
    });
  }

  // The very first account becomes the approved administrator; everyone after that waits for approval.
  function createAccount({ email: address, name, passwordHash = null, googleSub = null }) {
    return db.tx(() => {
      const first = !db.get('SELECT 1 FROM users LIMIT 1');
      const { lastInsertRowid } = db.run(
        'INSERT INTO users (email, name, password_hash, google_sub, role, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        address, name, passwordHash, googleSub, first ? 'admin' : 'user', first ? 'active' : 'pending', now(),
      );
      return userById(Number(lastInsertRowid));
    });
  }

  router.post('/register', registerLimit, async (req, res) => {
    const address = email(req.body.email);
    const name = text(req.body.name, 'Name', { max: 80 });
    password(req.body.password);
    const firstRun = !db.get('SELECT 1 FROM users LIMIT 1');
    if (firstRun && config.setupCode && sha256(String(req.body.setupCode ?? '').trim()) !== sha256(config.setupCode)) {
      throw new HttpError(403, 'BAD_SETUP_CODE', 'The setup code is not correct. It is the SETUP_CODE value set on the server.');
    }
    const passwordHash = await hashPassword(req.body.password);
    if (db.get('SELECT 1 FROM users WHERE email = ?', address)) throw new HttpError(409, 'EMAIL_TAKEN', 'An account with this email already exists');
    const user = createAccount({ email: address, name, passwordHash });
    startSession(req, res, user, 'full');
    res.status(201).json({ user: publicUser(userById(user.id)) });
  });

  router.post('/login', loginLimit, async (req, res) => {
    const address = email(req.body.email);
    if (typeof req.body.password !== 'string' || req.body.password.length > 200) throw badRequest('Password is required');
    const succeeded = reserveLogin(address, req);
    const user = db.get('SELECT * FROM users WHERE email = ?', address);
    if (!(await verifyPassword(req.body.password, user?.password_hash))) throw new HttpError(401, 'BAD_CREDENTIALS', 'Email or password is incorrect');
    succeeded();
    if (user.totp_secret) {
      startSession(req, res, user, '2fa');
      return res.json({ stage: '2fa' });
    }
    startSession(req, res, user, 'full');
    res.json({ user: publicUser(userById(user.id)) });
  });

  function consumeSecondFactor(user, input) {
    const code = String(input ?? '').replace(/\s/g, '');
    return db.tx(() => {
      const fresh = userById(user.id);
      const step = verifyTotp(vault.open(fresh.totp_secret), code, fresh.totp_last_step);
      if (step) {
        db.run('UPDATE users SET totp_last_step = ? WHERE id = ?', step, user.id);
        return true;
      }
      return db.run('DELETE FROM recovery_codes WHERE user_id = ? AND code_hash = ?', user.id, sha256(normalizeKey(code))).changes === 1;
    });
  }

  router.post('/2fa', loginLimit, (req, res) => {
    const user = req.pendingUser;
    if (!user) throw new HttpError(401, 'SIGNED_OUT', 'Your sign-in timed out. Start again.');
    const key = `2fa:${user.id}`;
    assertNotLocked(key);
    if (!consumeSecondFactor(user, req.body.code)) {
      recordFailure(key);
      db.run('UPDATE sessions SET attempts = attempts + 1 WHERE id_hash = ?', req.session.id_hash);
      if (req.session.attempts + 1 >= MAX_2FA_ATTEMPTS) {
        db.run('DELETE FROM sessions WHERE id_hash = ?', req.session.id_hash);
        throw new HttpError(401, 'SIGNED_OUT', 'Too many wrong codes. Sign in again.');
      }
      throw new HttpError(401, 'BAD_CODE', 'That code is not valid');
    }
    failures.delete(key);
    startSession(req, res, user, 'full');
    res.json({ user: publicUser(userById(user.id)) });
  });

  router.post('/logout', (req, res) => {
    if (req.session) db.run('DELETE FROM sessions WHERE id_hash = ?', req.session.id_hash);
    res.clearCookie(COOKIE, cookieOptions(req));
    res.json({ ok: true });
  });

  router.get('/me', (req, res) => {
    if (req.pendingUser) return res.json({ stage: '2fa' });
    res.json({ user: req.user ? publicUser(req.user) : null });
  });

  router.post('/password', requireUser, sensitiveLimit, async (req, res) => {
    assertUsable(req.user, { allowPasswordChange: true });
    const next = password(req.body.next);
    if (req.user.password_hash) {
      const key = `password:${req.user.id}`;
      assertNotLocked(key);
      recordFailure(key);
      if (typeof req.body.current !== 'string' || !(await verifyPassword(req.body.current, req.user.password_hash))) throw badRequest('Current password is incorrect', 'BAD_CREDENTIALS');
      failures.delete(key);
      if (req.body.current === next) throw badRequest('Choose a password you are not already using');
    }
    const passwordHash = await hashPassword(next);
    db.tx(() => {
      db.run('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', passwordHash, req.user.id);
      endOtherSessions(req.user, req);
    });
    res.json({ user: publicUser(userById(req.user.id)) });
  });

  router.post('/profile', requireActive, (req, res) => {
    db.run('UPDATE users SET name = ? WHERE id = ?', text(req.body.name, 'Name', { max: 80 }), req.user.id);
    res.json({ user: publicUser(userById(req.user.id)) });
  });

  router.post('/tour', requireActive, (req, res) => {
    db.run('UPDATE users SET tour_done = 1 WHERE id = ?', req.user.id);
    res.json({ user: publicUser(userById(req.user.id)) });
  });

  router.post('/2fa/setup', requireActive, sensitiveLimit, async (req, res) => {
    if (req.user.totp_secret) throw badRequest('Two-factor authentication is already on');
    const secret = newTotpSecret();
    db.run('UPDATE users SET totp_pending = ? WHERE id = ?', vault.seal(secret), req.user.id);
    const label = encodeURIComponent(`Investoracker:${req.user.email}`);
    const uri = `otpauth://totp/${label}?secret=${secret}&issuer=Investoracker&algorithm=SHA1&digits=6&period=30`;
    res.json({ secret, qr: await QRCode.toDataURL(uri, { margin: 1, width: 220 }) });
  });

  router.post('/2fa/enable', requireActive, sensitiveLimit, (req, res) => {
    if (req.user.totp_secret || !req.user.totp_pending) throw badRequest('Start the two-factor setup again');
    const step = verifyTotp(vault.open(req.user.totp_pending), String(req.body.code ?? '').replace(/\s/g, ''), totpStep() - 2);
    if (!step) throw badRequest('That code is not valid. Check the time on your phone and try the next code.', 'BAD_CODE');
    const codes = Array.from({ length: 8 }, newRecoveryCode);
    db.tx(() => {
      db.run('UPDATE users SET totp_secret = totp_pending, totp_pending = NULL, totp_last_step = ? WHERE id = ?', step, req.user.id);
      db.run('DELETE FROM recovery_codes WHERE user_id = ?', req.user.id);
      for (const code of codes) db.run('INSERT INTO recovery_codes (user_id, code_hash) VALUES (?, ?)', req.user.id, sha256(normalizeKey(code)));
      endOtherSessions(req.user, req);
    });
    res.json({ recoveryCodes: codes, user: publicUser(userById(req.user.id)) });
  });

  router.post('/2fa/disable', requireActive, sensitiveLimit, (req, res) => {
    if (!req.user.totp_secret) throw badRequest('Two-factor authentication is not on');
    const key = `2fa:${req.user.id}`;
    assertNotLocked(key);
    if (!consumeSecondFactor(req.user, req.body.code)) {
      recordFailure(key);
      throw badRequest('That code is not valid', 'BAD_CODE');
    }
    db.tx(() => {
      db.run('UPDATE users SET totp_secret = NULL, totp_last_step = 0 WHERE id = ?', req.user.id);
      db.run('DELETE FROM recovery_codes WHERE user_id = ?', req.user.id);
    });
    res.json({ user: publicUser(userById(req.user.id)) });
  });

  router.post('/redeem', requireUser, sensitiveLimit, (req, res) => {
    if (req.user.status !== 'active') throw new HttpError(403, 'ACCOUNT_PENDING', 'An administrator has to approve this account first');
    const key = normalizeKey(text(req.body.key, 'License key', { max: 60 }));
    const user = db.tx(() => {
      const account = userById(req.user.id);
      if (account.role === 'admin' || !account.expires_at) throw badRequest('This account does not expire, so it does not need a license key');
      const license = db.get('SELECT * FROM licenses WHERE key_hash = ? AND redeemed_at IS NULL AND revoked_at IS NULL', sha256(key));
      if (!license) throw badRequest('This license key is not valid or has already been used', 'BAD_LICENSE');
      const base = Math.max(Date.now(), Date.parse(account.expires_at));
      db.run('UPDATE users SET expires_at = ? WHERE id = ?', addDuration(base, license.amount, license.unit), account.id);
      db.run('UPDATE licenses SET redeemed_by = ?, redeemed_at = ? WHERE id = ?', account.email, now(), license.id);
      return userById(account.id);
    });
    res.json({ user: publicUser(user) });
  });

  function googleSettings() {
    const clientId = settings.get('google_client_id');
    const sealed = settings.get('google_client_secret');
    return clientId && sealed ? { clientId, clientSecret: vault.open(sealed) } : null;
  }
  const redirectUri = (req) => `${config.publicUrl || `${req.protocol}://${req.get('host')}`}/api/auth/google/callback`;

  router.get('/google/start', loginLimit, (req, res) => {
    const google = googleSettings();
    if (!google) return res.redirect('/login?error=google_off');
    const link = req.query.link === '1';
    if (link) {
      if (!req.user) return res.redirect('/login');
      assertUsable(req.user);
    }
    const flow = { state: randomToken(24), nonce: randomToken(24), verifier: randomToken(48), linkUser: link ? req.user.id : null, until: Date.now() + 600_000 };
    res.cookie(GOOGLE_COOKIE, vault.seal(JSON.stringify(flow)), cookieOptions(req, { maxAge: 600_000, path: '/api/auth/google' }));
    const query = new URLSearchParams({
      client_id: google.clientId,
      redirect_uri: redirectUri(req),
      response_type: 'code',
      scope: 'openid email profile',
      state: flow.state,
      nonce: flow.nonce,
      code_challenge: crypto.createHash('sha256').update(flow.verifier).digest('base64url'),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${query}`);
  });

  router.get('/google/callback', loginLimit, async (req, res) => {
    res.clearCookie(GOOGLE_COOKIE, cookieOptions(req, { path: '/api/auth/google' }));
    const fail = (code) => res.redirect(`/login?error=${code}`);
    const google = googleSettings();
    if (!google) return fail('google_off');
    let flow;
    try {
      flow = JSON.parse(vault.open(readCookie(req, GOOGLE_COOKIE) || ''));
    } catch {
      return fail('google_failed');
    }
    if (flow.until < Date.now() || !req.query.state || req.query.state !== flow.state || typeof req.query.code !== 'string') return fail('google_failed');

    let claims;
    try {
      const response = await fetchImpl('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code: req.query.code, client_id: google.clientId, client_secret: google.clientSecret,
          redirect_uri: redirectUri(req), grant_type: 'authorization_code', code_verifier: flow.verifier,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      const tokens = await response.json();
      // The ID token arrives straight from Google over TLS, which OpenID Connect accepts in place of a signature check.
      claims = JSON.parse(Buffer.from(tokens.id_token.split('.')[1], 'base64url').toString('utf8'));
    } catch {
      return fail('google_failed');
    }
    const trusted = claims.aud === google.clientId
      && ['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss)
      && claims.exp * 1000 > Date.now() && claims.nonce === flow.nonce
      && claims.email_verified === true && claims.sub && claims.email;
    if (!trusted) return fail('google_failed');

    const linked = db.get('SELECT * FROM users WHERE google_sub = ?', claims.sub);
    if (flow.linkUser) {
      if (!req.user || req.user.id !== flow.linkUser) return fail('google_failed');
      if (linked && linked.id !== req.user.id) return res.redirect('/app/account?error=google_in_use');
      db.run('UPDATE users SET google_sub = ? WHERE id = ?', claims.sub, req.user.id);
      return res.redirect('/app/account?linked=1');
    }
    let user = linked;
    if (!user) {
      // Never attach Google to an existing password account here: its email was not verified, so its owner must link it while signed in.
      if (db.get('SELECT 1 FROM users WHERE email = ?', claims.email)) return fail('google_link_first');
      user = createAccount({ email: claims.email.toLowerCase(), name: String(claims.name || claims.email).slice(0, 80), googleSub: claims.sub });
    }
    startSession(req, res, user, user.totp_secret ? '2fa' : 'full');
    res.redirect(user.totp_secret ? '/login?step=2fa' : '/app');
  });

  router.post('/google/unlink', requireActive, (req, res) => {
    if (!req.user.password_hash) throw badRequest('Set a password before disconnecting Google, otherwise you could not sign in');
    db.run('UPDATE users SET google_sub = NULL WHERE id = ?', req.user.id);
    res.json({ user: publicUser(userById(req.user.id)) });
  });

  return { router, loadSession, requireActive, requireAdmin, googleEnabled: () => Boolean(googleSettings()), redirectUri };
}
