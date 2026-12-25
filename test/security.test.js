import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { daysAgo, startApp, trade } from './helpers.js';

describe('Security', () => {
  let app;
  let admin;
  let alice;
  let mallory;
  before(async () => {
    app = await startApp();
    admin = await app.signUp('owner');
    alice = await app.activeUser(admin, 'alice');
    mallory = await app.activeUser(admin, 'mallory');
  });
  after(() => app.close());

  test('Anonymous visitors reach no data or administration route', async () => {
    const visitor = app.client();
    for (const url of ['/api/portfolio/summary', '/api/portfolio/history?range=ALL', '/api/transactions', '/api/instruments?platform=csx', '/api/admin/users', '/api/admin/settings', '/api/admin/licenses']) {
      assert.equal((await visitor.get(url)).status, 401, url);
    }
  });

  test('Normal users cannot use any administration route', async () => {
    const attempts = [
      ['GET', '/api/admin/users'], ['POST', '/api/admin/users'], ['PATCH', `/api/admin/users/${mallory.id}`], ['DELETE', `/api/admin/users/${alice.id}`],
      ['POST', `/api/admin/users/${alice.id}/reset-password`], ['POST', `/api/admin/users/${mallory.id}/renew`], ['GET', '/api/admin/licenses'], ['POST', '/api/admin/licenses'],
      ['GET', '/api/admin/settings'], ['PUT', '/api/admin/settings'], ['POST', '/api/admin/feeds/refresh'],
    ];
    for (const [method, url] of attempts) assert.equal((await mallory.call(method, url, method === 'GET' ? undefined : {})).code, 'ADMIN_ONLY', `${method} ${url}`);
  });

  test('Users cannot read, change or delete each other\'s records', async () => {
    const id = app.instrument('csx', 'ABC');
    const saved = (await alice.post('/api/transactions', trade(id, 'BUY', daysAgo(5), { quantity: 10, money: 90_000 }))).data.id;
    await alice.post(`/api/instruments/${id}/prices`, { prices: [{ date: daysAgo(4), close: 9500 }] });
    assert.equal((await mallory.get('/api/transactions')).data.length, 0);
    assert.equal((await mallory.get(`/api/portfolio/history?scope=instrument:${id}&range=ALL`)).data.length, 0);
    assert.equal((await mallory.get(`/api/instruments/${id}/prices`)).data.length, 0);
    assert.equal((await mallory.put(`/api/transactions/${saved}`, trade(id, 'BUY', daysAgo(5), { quantity: 1, money: 1 }))).status, 404);
    assert.equal((await mallory.delete(`/api/transactions/${saved}`)).status, 404);
    assert.equal((await mallory.delete(`/api/instruments/${id}/prices/${daysAgo(4)}`)).status, 404);
    assert.equal((await alice.get('/api/transactions')).data[0].quantity, 10);
  });

  test('Sign-up cannot grant itself a role, approval or expiry', async () => {
    const user = app.client();
    const { data } = await user.post('/api/auth/register', { name: 'Sneaky', email: 'sneaky@example.com', password: 'long-enough-pass', role: 'admin', status: 'active', expiresAt: null });
    assert.equal(data.user.role, 'user');
    assert.equal(data.user.status, 'pending');
  });

  test('State changes without the application header are refused (CSRF)', async () => {
    const forged = await alice.post('/api/auth/logout', {}, { headers: { 'X-Requested-With': '' } });
    assert.equal(forged.code, 'CSRF');
    assert.equal((await alice.get('/api/transactions')).status, 200);
    assert.equal(forged.headers.get('access-control-allow-origin'), null);
  });

  test('Session cookies are HttpOnly, SameSite, Secure behind HTTPS, and only their hash is stored', async () => {
    const proxied = await startApp({ config: { trustProxy: 1 } });
    try {
      const response = await proxied.client().post('/api/auth/register', { name: 'a', email: 'a@example.com', password: 'long-enough-pass' }, { headers: { 'X-Forwarded-Proto': 'https' } });
      const cookie = response.headers.getSetCookie()[0];
      assert.match(cookie, /HttpOnly/);
      assert.match(cookie, /SameSite=Lax/);
      assert.match(cookie, /Secure/);
      const token = cookie.split(';')[0].split('=')[1];
      assert.equal(proxied.db.all('SELECT id_hash FROM sessions').some((row) => row.id_hash === token), false);
    } finally {
      await proxied.close();
    }
  });

  test('Signing out and changing the password end sessions on the server', async () => {
    const first = await app.activeUser(admin, 'rotating');
    const second = app.client();
    await second.post('/api/auth/login', { email: 'rotating@example.com', password: 'password-of-rotating' });
    await first.post('/api/auth/password', { current: 'password-of-rotating', next: 'a-different-password' });
    assert.equal((await second.get('/api/transactions')).status, 401);
    const stolen = new Map(first.jar);
    await first.post('/api/auth/logout');
    for (const [key, value] of stolen) second.jar.set(key, value);
    assert.equal((await second.get('/api/transactions')).status, 401);
  });

  test('SQL and script injection attempts are stored or searched as plain text', async () => {
    const payload = "'; DROP TABLE users; --";
    assert.equal((await alice.get(`/api/instruments?platform=csx&q=${encodeURIComponent(payload)}`)).status, 200);
    assert.equal((await alice.get(`/api/instruments?platform=${encodeURIComponent("csx' OR 1=1")}`)).status, 400);
    assert.equal((await alice.get(`/api/portfolio/history?range=ALL&scope=${encodeURIComponent('instrument:1 OR 1=1')}`)).status, 400);
    await alice.post('/api/auth/profile', { name: '<img src=x onerror=alert(1)>' });
    assert.equal((await alice.get('/api/auth/me')).data.user.name, '<img src=x onerror=alert(1)>');
    assert.ok(app.db.get('SELECT COUNT(*) AS n FROM users').n > 2);
  });

  test('Malformed and oversized input is rejected without a server error', async () => {
    const id = app.instrument('moomoo', 'AAPL');
    const bad = [
      { quantity: -1, money: 10 }, { quantity: 1e16, money: 10 }, { quantity: '1', money: 10 }, { quantity: 1, money: 10, fee: -5 }, { quantity: null }, { quantity: 1, money: 1, note: 'x'.repeat(201) },
    ];
    for (const values of bad) assert.equal((await alice.post('/api/transactions', trade(id, 'BUY', daysAgo(1), values))).status, 400, JSON.stringify(values));
    assert.equal((await alice.post('/api/transactions', trade(id, 'BUY', '2025-02-30', { quantity: 1, money: 1 }))).status, 400);
    assert.equal((await alice.post('/api/transactions', trade(id, 'BUY', daysAgo(-3), { quantity: 1, money: 1 }))).status, 400);
    assert.equal((await alice.post('/api/transactions', '{broken', { raw: true })).status, 400);
    assert.equal((await alice.post('/api/transactions', [1, 2])).status, 400);
    assert.equal((await alice.post('/api/auth/profile', { name: 'x'.repeat(60_000) })).status, 413);
    assert.equal((await alice.post('/api/auth/profile', { name: { $gt: '' } })).status, 400);
    assert.equal((await alice.post(`/api/instruments/${id}/prices`, { prices: [{ date: daysAgo(1), close: 5 }, { date: 'bad', close: 5 }] })).status, 400);
  });

  test('Files outside the public folder cannot be read', async () => {
    for (const url of ['/../package.json', '/..%2f..%2fpackage.json', '/assets/..%2f..%2f..%2fpackage.json', '/%2e%2e/%2e%2e/server/index.js', '/.env', '/data/secret.key']) {
      const response = await app.client().get(url);
      assert.ok(!String(JSON.stringify(response.data)).includes('investoracker/') && !String(response.data).includes('"scripts"') && !String(response.data).includes('createApp'), url);
    }
  });

  test('Security headers are present and scripts are limited to this server', async () => {
    const { headers } = await app.client().get('/');
    const policy = headers.get('content-security-policy');
    assert.match(policy, /default-src 'self'/);
    assert.match(policy, /script-src 'self'(;|$)/);
    assert.match(policy, /frame-ancestors 'none'/);
    assert.equal(headers.get('x-content-type-options'), 'nosniff');
    assert.equal(headers.get('x-powered-by'), null);
    assert.ok(headers.get('strict-transport-security'));
  });

  test('Secrets never appear in responses', async () => {
    const everything = JSON.stringify([(await admin.get('/api/admin/users')).data, (await admin.get('/api/admin/settings')).data, (await alice.get('/api/auth/me')).data]);
    for (const word of ['password_hash', 'scrypt$', 'totp_secret', 'google_client_secret', 'id_hash']) assert.ok(!everything.includes(word), word);
  });

  test('Administrators cannot lock themselves out', async () => {
    for (const attempt of [admin.patch(`/api/admin/users/${admin.id}`, { role: 'user' }), admin.delete(`/api/admin/users/${admin.id}`)]) assert.equal((await attempt).code, 'SELF_CHANGE');
  });

  const guess = (user, address, password, email = 'target@example.com') => user.post('/api/auth/login', { email, password }, { headers: { 'X-Forwarded-For': address } });

  test('Password guessing is blocked, also when the guesses arrive in parallel', async () => {
    const limited = await startApp({ rateLimits: true, config: { trustProxy: 1 } });
    try {
      await limited.signUp('target');
      const burst = await Promise.all(Array.from({ length: 25 }, (_, i) => guess(limited.client(), '203.0.113.9', `guess-${i}`)));
      assert.equal(burst.filter((item) => item.code === 'BAD_CREDENTIALS').length, 10);
      assert.equal(burst.filter((item) => item.code === 'ACCOUNT_LOCKED').length, 15);
      let last;
      for (let i = 0; i < 6; i++) last = await guess(limited.client(), '203.0.113.9', 'guess', `nobody${i}@example.com`);
      assert.equal(last.code, 'RATE_LIMITED');
    } finally {
      await limited.close();
    }
  });

  test('A stranger cannot lock the owner out, while guessing from many addresses still ends', async () => {
    const limited = await startApp({ rateLimits: true, config: { trustProxy: 1 } });
    try {
      await limited.signUp('target');
      for (let i = 0; i < 11; i++) await guess(limited.client(), '203.0.113.9', 'wrong');
      assert.equal((await guess(limited.client(), '203.0.113.9', 'password-of-target')).code, 'ACCOUNT_LOCKED');
      assert.equal((await guess(limited.client(), '198.51.100.7', 'password-of-target')).status, 200);
      const spread = await Promise.all(Array.from({ length: 110 }, (_, i) => guess(limited.client(), `192.0.2.${i}`, 'wrong')));
      assert.equal(spread.at(-1).code, 'ACCOUNT_LOCKED');
    } finally {
      await limited.close();
    }
  });

  test('With a setup code configured, a stranger cannot claim the administrator account', async () => {
    const guarded = await startApp({ config: { setupCode: 'open-sesame' } });
    try {
      const body = { name: 'First', email: 'first@example.com', password: 'long-enough-pass' };
      assert.equal((await guarded.client().get('/api/config')).data.setupCodeRequired, true);
      assert.equal((await guarded.client().post('/api/auth/register', body)).code, 'BAD_SETUP_CODE');
      assert.equal((await guarded.client().post('/api/auth/register', { ...body, setupCode: 'open-sesame' })).data.user.role, 'admin');
      assert.equal((await guarded.client().post('/api/auth/register', { ...body, email: 'next@example.com' })).data.user.role, 'user');
    } finally {
      await guarded.close();
    }
  });
  test('A pending two-factor sign-in is discarded after five wrong codes', async () => {
    const { totpCode, totpStep } = await import('../server/crypto.js');
    const user = await app.activeUser(admin, 'guarded');
    const { secret } = (await user.post('/api/auth/2fa/setup')).data;
    await user.post('/api/auth/2fa/enable', { code: totpCode(secret, totpStep()) });
    const attacker = app.client();
    await attacker.post('/api/auth/login', { email: 'guarded@example.com', password: 'password-of-guarded' });
    let last;
    for (let i = 0; i < 5; i++) last = await attacker.post('/api/auth/2fa', { code: 'WRONG' });
    assert.equal(last.code, 'SIGNED_OUT');
    assert.equal((await attacker.post('/api/auth/2fa', { code: totpCode(secret, totpStep() + 1) })).status, 401);
  });

  test('Deployment files expose no port, no updater and no secret', () => {
    const compose = fs.readFileSync('docker-compose.yml', 'utf8');
    const dockerfile = fs.readFileSync('Dockerfile', 'utf8');
    assert.doesNotMatch(compose, /^\s*ports:/m);
    assert.match(compose, /tunnel_net:\s*\n\s*external: true/);
    assert.doesNotMatch(compose + dockerfile, /watchtower|auto-?update/i);
    assert.match(dockerfile, /^USER node$/m);
    assert.match(fs.readFileSync('.dockerignore', 'utf8'), /^data$/m);
  });
});
