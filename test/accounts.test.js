import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers.js';
import { totpCode, totpStep } from '../server/crypto.js';

const PAST = '2020-01-01T00:00:00.000Z';

describe('Accounts', () => {
  let app;
  let admin;
  before(async () => {
    app = await startApp();
    assert.equal((await app.client().get('/api/config')).data.firstRun, true);
    admin = await app.signUp('owner');
  });
  after(() => app.close());
  const me = async (user) => (await user.get('/api/auth/me')).data.user;

  test('First sign-up is the administrator, later ones wait for approval', async () => {
    assert.equal((await me(admin)).role, 'admin');
    assert.equal((await me(admin)).status, 'active');
    const user = await app.signUp('second');
    assert.equal((await me(user)).role, 'user');
    assert.equal((await user.get('/api/portfolio/summary')).code, 'ACCOUNT_PENDING');
    assert.equal((await user.post('/api/auth/profile', { name: 'x' })).code, 'ACCOUNT_PENDING');
    await admin.patch(`/api/admin/users/${user.id}`, { status: 'active' });
    assert.equal((await user.get('/api/portfolio/summary')).status, 200);
  });

  test('Administrator adds a user, who must replace the temporary password', async () => {
    const created = await admin.post('/api/admin/users', { name: 'Hired', email: 'Hired@Example.com', password: 'temporary-pass', role: 'user' });
    assert.equal(created.status, 201);
    const user = app.client();
    assert.equal((await user.post('/api/auth/login', { email: 'hired@example.com', password: 'temporary-pass' })).data.user.mustChangePassword, true);
    assert.equal((await user.get('/api/portfolio/summary')).code, 'PASSWORD_CHANGE_REQUIRED');
    assert.equal((await user.post('/api/auth/password', { current: 'temporary-pass', next: 'temporary-pass' })).status, 400);
    assert.equal((await user.post('/api/auth/password', { current: 'temporary-pass', next: 'my-own-password' })).status, 200);
    assert.equal((await user.get('/api/portfolio/summary')).status, 200);
  });

  test('Password reset signs the user out and replaces the password; removal ends access', async () => {
    const user = await app.activeUser(admin, 'forgetful');
    await admin.post(`/api/admin/users/${user.id}/reset-password`, { password: 'reset-password-1' });
    assert.equal(await me(user), null);
    assert.equal((await user.post('/api/auth/login', { email: 'forgetful@example.com', password: 'password-of-forgetful' })).status, 401);
    assert.equal((await user.post('/api/auth/login', { email: 'forgetful@example.com', password: 'reset-password-1' })).status, 200);
    await admin.delete(`/api/admin/users/${user.id}`);
    assert.equal(await me(user), null);
  });

  test('Expired users can sign in but do nothing until a license key reactivates them', async () => {
    const user = await app.activeUser(admin, 'lapsed');
    await admin.patch(`/api/admin/users/${user.id}`, { expiresAt: PAST });
    assert.equal((await user.post('/api/auth/login', { email: 'lapsed@example.com', password: 'password-of-lapsed' })).data.user.expired, true);
    for (const url of ['/api/portfolio/summary', '/api/transactions', '/api/platforms']) assert.equal((await user.get(url)).code, 'ACCOUNT_EXPIRED');
    const [key, other] = (await admin.post('/api/admin/licenses', { amount: 3, unit: 'month', count: 2, note: 'test' })).data;
    assert.match(key.key, /^INVT(-[A-Z2-9]{5}){4}$/);
    const redeemed = await user.post('/api/auth/redeem', { key: key.key.toLowerCase().replaceAll('-', ' ') });
    assert.equal(redeemed.data.user.expired, false);
    const days = (Date.parse(redeemed.data.user.expiresAt) - Date.now()) / 86_400_000;
    assert.ok(days > 88 && days < 93);
    assert.equal((await user.get('/api/portfolio/summary')).status, 200);
    assert.equal((await user.post('/api/auth/redeem', { key: key.key })).code, 'BAD_LICENSE', 'a key works once');
    await admin.post(`/api/admin/licenses/${other.id}/revoke`);
    assert.equal((await user.post('/api/auth/redeem', { key: other.key })).code, 'BAD_LICENSE', 'a revoked key does not work');
    const list = (await admin.get('/api/admin/licenses')).data;
    assert.equal(list.find((item) => item.id === key.id).redeemedBy, 'lapsed@example.com');
  });

  test('Administrator renews without a key; accounts without an end date refuse keys', async () => {
    const user = await app.activeUser(admin, 'renewed');
    const [key] = (await admin.post('/api/admin/licenses', { amount: 10, unit: 'day' })).data;
    assert.equal((await user.post('/api/auth/redeem', { key: key.key })).status, 400);
    await admin.patch(`/api/admin/users/${user.id}`, { expiresAt: PAST });
    assert.equal((await user.get('/api/portfolio/summary')).code, 'ACCOUNT_EXPIRED');
    assert.equal((await admin.post(`/api/admin/users/${user.id}/renew`, { amount: 1, unit: 'year' })).data.expired, false);
    assert.equal((await user.get('/api/portfolio/summary')).status, 200);
  });

  test('Two-factor: set up, sign in with a code, use a recovery code once, turn off', async () => {
    const user = await app.activeUser(admin, 'careful');
    const { secret, qr } = (await user.post('/api/auth/2fa/setup')).data;
    assert.match(qr, /^data:image\/png/);
    assert.equal((await user.post('/api/auth/2fa/enable', { code: '000000' })).status, 400);
    const enabled = await user.post('/api/auth/2fa/enable', { code: totpCode(secret, totpStep()) });
    assert.equal(enabled.data.recoveryCodes.length, 8);
    const login = async () => {
      const next = app.client();
      assert.equal((await next.post('/api/auth/login', { email: 'careful@example.com', password: 'password-of-careful' })).data.stage, '2fa');
      return next;
    };
    const device = await login();
    assert.equal((await device.get('/api/portfolio/summary')).code, 'SIGNED_OUT', 'the password alone opens nothing');
    assert.equal((await device.post('/api/auth/2fa', { code: totpCode(secret, totpStep()) })).status, 401, 'a used code is refused');
    assert.equal((await device.post('/api/auth/2fa', { code: totpCode(secret, totpStep() + 1) })).status, 200);
    assert.equal((await device.get('/api/portfolio/summary')).status, 200);
    const [recovery] = enabled.data.recoveryCodes;
    assert.equal((await (await login()).post('/api/auth/2fa', { code: recovery.toLowerCase() })).status, 200);
    assert.equal((await (await login()).post('/api/auth/2fa', { code: recovery })).status, 401);
    assert.equal((await device.post('/api/auth/2fa/disable', { code: enabled.data.recoveryCodes[1] })).data.user.twoFactor, false);
  });

  test('Administrators can turn off two-factor for someone who lost their phone', async () => {
    const user = await app.activeUser(admin, 'lostphone');
    const { secret } = (await user.post('/api/auth/2fa/setup')).data;
    await user.post('/api/auth/2fa/enable', { code: totpCode(secret, totpStep()) });
    await admin.post(`/api/admin/users/${user.id}/reset-2fa`);
    assert.ok((await user.post('/api/auth/login', { email: 'lostphone@example.com', password: 'password-of-lostphone' })).data.user);
  });

  test('Tour completion is remembered', async () => {
    assert.equal((await me(admin)).tourDone, false);
    await admin.post('/api/auth/tour');
    assert.equal((await me(admin)).tourDone, true);
  });

  test('Landing page is on by default and can be switched off by the administrator', async () => {
    assert.equal((await app.client().get('/api/config')).data.landingEnabled, true);
    await admin.put('/api/admin/settings', { landingEnabled: false });
    assert.equal((await app.client().get('/api/config')).data.landingEnabled, false);
    await admin.put('/api/admin/settings', { landingEnabled: true });
  });

  test('Google sign-in: configured in settings, creates pending users, links only while signed in', async () => {
    const clientId = '123-abc.apps.googleusercontent.com';
    assert.equal((await app.client().get('/api/auth/google/start')).headers.get('location'), '/login?error=google_off');
    const saved = await admin.put('/api/admin/settings', { googleClientId: clientId, googleClientSecret: 'very-secret-value' });
    assert.equal(saved.data.googleSecretSet, true);
    assert.ok(!JSON.stringify(saved.data).includes('very-secret-value'));
    assert.ok(!app.db.get("SELECT value FROM settings WHERE key = 'google_client_secret'").value.includes('very-secret-value'));
    assert.equal((await app.client().get('/api/config')).data.googleEnabled, true);

    const flow = async (user, claims, { link = false, state, change = {} } = {}) => {
      const start = new URL((await user.get(`/api/auth/google/start${link ? '?link=1' : ''}`)).headers.get('location'));
      assert.equal(start.searchParams.get('code_challenge_method'), 'S256');
      const payload = { iss: 'https://accounts.google.com', aud: clientId, exp: Date.now() / 1000 + 600, nonce: start.searchParams.get('nonce'), email_verified: true, ...claims, ...change };
      app.source.google = { id_token: `x.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.x` };
      return (await user.get(`/api/auth/google/callback?code=abc&state=${state ?? start.searchParams.get('state')}`)).headers.get('location');
    };
    const person = { sub: 'g-1', email: 'gmail.person@example.com', name: 'Gmail Person' };
    const visitor = app.client();
    assert.equal(await flow(visitor, person), '/app');
    assert.equal((await me(visitor)).status, 'pending');
    assert.equal(await flow(app.client(), person, { state: 'forged' }), '/login?error=google_failed');
    assert.equal(await flow(app.client(), person, { change: { aud: 'someone-else' } }), '/login?error=google_failed');
    assert.equal(await flow(app.client(), person, { change: { nonce: 'other' } }), '/login?error=google_failed');
    assert.equal(await flow(app.client(), person, { change: { email_verified: false } }), '/login?error=google_failed');

    const local = await app.activeUser(admin, 'local');
    const same = { sub: 'g-2', email: 'local@example.com' };
    assert.equal(await flow(app.client(), same), '/login?error=google_link_first', 'an existing password account is never taken over');
    assert.equal(await flow(local, same, { link: true }), '/app/account?linked=1');
    assert.equal(await flow(app.client(), same), '/app');
    await admin.put('/api/admin/settings', { googleClientId: '' });
    assert.equal((await app.client().get('/api/config')).data.googleEnabled, false);
  });
});

describe('Updates and caching', () => {
  let app;
  before(async () => {
    app = await startApp();
  });
  after(() => app.close());

  test('Pages are never cached, hashed files are cached forever, and the build is announced', async () => {
    const visitor = app.client();
    for (const url of ['/', '/app/holdings']) {
      const page = await visitor.get(url);
      assert.equal(page.status, 200);
      assert.equal(page.headers.get('cache-control'), 'no-store');
    }
    assert.match((await visitor.get('/assets/app-abc123.js')).headers.get('cache-control'), /immutable/);
    assert.equal((await visitor.get('/theme.js')).headers.get('cache-control'), 'no-cache');
    assert.equal((await visitor.get('/assets/old-build.js')).status, 404, 'a missing file never returns the page instead');
    const version = await visitor.get('/api/version');
    assert.equal(version.headers.get('x-app-build'), 'test-build');
    assert.equal(version.headers.get('cache-control'), 'no-store');
    assert.equal(version.data.version, '9.9.9');
    assert.equal((await visitor.get('/api/config')).data.releaseDate, '2026-01-31');
  });
});
