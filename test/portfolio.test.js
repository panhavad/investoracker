import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import { daysAgo, near, startApp, trade, TODAY } from './helpers.js';

describe('Portfolio', () => {
  let app;
  let admin;
  before(async () => {
    app = await startApp();
    admin = await app.signUp('owner');
  });
  after(() => app.close());
  const summary = async (user) => (await user.get('/api/portfolio/summary')).data;
  const history = async (user, scope = 'all', range = 'ALL') => (await user.get(`/api/portfolio/history?scope=${scope}&range=${range}`)).data;

  test('Every platform offers a searchable list of investments', async () => {
    for (const platform of ['csx', 'binance', 'moomoo', 'fidelity']) {
      const { data } = await admin.get(`/api/instruments?platform=${platform}`);
      assert.ok(data.items.length >= 10, platform);
    }
    assert.equal((await admin.get('/api/instruments?platform=csx&q=acleda')).data.items[0].symbol, 'ABC');
    assert.equal((await admin.get('/api/instruments?platform=csx&q=newco')).data.items[0].symbol, 'NEWCO', 'new CSX listings appear by themselves');
    const { data } = await admin.get('/api/instruments?platform=moomoo&q=tencent');
    assert.equal(data.items[0].currency, 'HKD');
    assert.equal((await admin.get('/api/instruments?platform=moomoo&q=EVIL')).data.items.length, 0);
    assert.equal((await admin.get('/api/instruments?platform=csx&q=%25')).data.items.length, 0, 'wildcards are treated as text');
  });

  test('Money alone is enough: price is looked up, quantity derived, and a point stored for every day', async () => {
    const user = await app.activeUser(admin, 'buyer');
    app.source.yahoo.AAPL = (date) => (date < daysAgo(5) ? 100 : 125);
    const id = app.instrument('moomoo', 'AAPL');
    const created = await user.post('/api/transactions', trade(id, 'BUY', daysAgo(30), { money: 1000 }));
    assert.equal(created.status, 201);
    const [saved] = (await user.get('/api/transactions')).data;
    assert.equal(saved.quantity, 10);
    const points = await history(user);
    assert.equal(points.length, 31);
    assert.equal(points[0].pnl, 0);
    assert.equal(points.at(-1).t, TODAY);
    assert.equal(points.at(-1).pnl, 250);
    assert.equal(app.db.get('SELECT COUNT(*) AS n FROM pnl_points WHERE user_id = ?', user.id).n, 31);
    assert.equal((await history(user, 'all', '1W')).length, 8);
    assert.equal((await history(user, 'all', '1D')).length, 1);
  });

  test('Quantity alone, both values, and price at the exact minute for coins', async () => {
    const user = await app.activeUser(admin, 'coins');
    const id = app.instrument('binance', 'BTC');
    await user.post('/api/transactions', trade(id, 'BUY', daysAgo(10), { quantity: 0.01 }));
    await user.post('/api/transactions', trade(id, 'BUY', daysAgo(9), { quantity: 0.01, money: 450, fee: 1 }));
    const { totals, holdings } = await summary(user);
    assert.equal(totals.investedUsd, 951);
    assert.equal(totals.pnlUsd, 49);
    assert.equal(holdings[0].averageCost, 47_550);
    const quote = (await user.get(`/api/instruments/${id}/quote?date=${daysAgo(5)}&time=10:00&at=${daysAgo(5)}T03:00:00.000Z`)).data;
    assert.equal(quote.price, 50_000);
    assert.equal(quote.asOf, `${daysAgo(5)}T03:00:00.000Z`);
    assert.equal(quote.held, 0.02);
  });

  test('Withdrawals: by amount, everything, and never more than was held on that day', async () => {
    const user = await app.activeUser(admin, 'seller');
    const id = app.instrument('moomoo', 'SELL');
    await user.post('/api/transactions', trade(id, 'BUY', daysAgo(20), { quantity: 10, money: 900 }));
    assert.equal((await user.post('/api/transactions', trade(id, 'WITHDRAW', daysAgo(25), { quantity: 1, money: 100 }))).code, 'NOT_ENOUGH_HELD');
    assert.equal((await user.post('/api/transactions', trade(id, 'WITHDRAW', daysAgo(3), { quantity: 11, money: 1100 }))).code, 'NOT_ENOUGH_HELD');
    await user.post('/api/transactions', trade(id, 'WITHDRAW', daysAgo(5), { money: 400 }));
    let data = await summary(user);
    assert.equal(data.holdings[0].quantity, 6);
    assert.equal(data.totals.withdrawnUsd, 400);
    assert.equal(data.totals.pnlUsd, 100);
    await user.post('/api/transactions', trade(id, 'WITHDRAW', daysAgo(2), { money: 600.1 }));
    data = await summary(user);
    assert.equal(data.holdings[0].quantity, 0, 'an amount a few cents off the full value closes the holding');
    assert.ok(near(data.totals.pnlUsd, 100.1));
  });

  test('Editing or deleting a transaction rewrites history, and cannot break the ledger', async () => {
    const user = await app.activeUser(admin, 'editor');
    const id = app.instrument('moomoo', 'EDIT');
    const buy = (await user.post('/api/transactions', trade(id, 'BUY', daysAgo(10), { money: 1000 }))).data.id;
    const sell = (await user.post('/api/transactions', trade(id, 'WITHDRAW', daysAgo(4), { quantity: 5, money: 500 }))).data.id;
    assert.equal((await user.delete(`/api/transactions/${buy}`)).code, 'NOT_ENOUGH_HELD');
    assert.equal((await user.put(`/api/transactions/${buy}`, trade(id, 'BUY', daysAgo(2), { money: 1000 }))).code, 'NOT_ENOUGH_HELD');
    assert.equal((await user.get('/api/transactions')).data.length, 2, 'rejected changes are rolled back');
    assert.equal((await user.put(`/api/transactions/${buy}`, trade(id, 'BUY', daysAgo(20), { quantity: 10, money: 800 }))).status, 200);
    const points = await history(user);
    assert.equal(points.length, 21);
    assert.equal(points.at(-1).pnl, 200);
    await user.delete(`/api/transactions/${sell}`);
    await user.delete(`/api/transactions/${buy}`);
    assert.equal((await history(user)).length, 0);
    assert.equal((await summary(user)).totals.valueUsd, 0);
  });

  test('CSX: riel is converted, the buy price is used until collection starts, and own prices fill the gap', async () => {
    const user = await app.activeUser(admin, 'khmer');
    const id = app.instrument('csx', 'ABC');
    const missing = await user.post('/api/transactions', trade(id, 'BUY', daysAgo(40), { money: 4_000_000 }));
    assert.equal(missing.code, 'PRICE_UNAVAILABLE');
    await user.post('/api/transactions', trade(id, 'BUY', daysAgo(40), { quantity: 500, money: 4_000_000 }));
    const { totals, holdings, khrPerUsd } = await summary(user);
    assert.equal(khrPerUsd, 4000);
    assert.equal(totals.investedUsd, 1000);
    assert.equal(totals.valueUsd, 1250);
    assert.equal(holdings[0].price, 10_000);
    let points = await history(user, `instrument:${id}`);
    assert.equal(points[10].source, 'trade');
    assert.equal(points[10].pnl, 0);
    assert.equal((await user.post(`/api/instruments/${id}/prices`, { prices: [{ date: daysAgo(30), close: 9000 }, { date: daysAgo(2), close: 1 }] })).data.saved, 2);
    points = await history(user, `instrument:${id}`);
    assert.equal(points[10].source, 'user');
    assert.equal(points[10].pnl, 125);
    assert.equal(points.at(-1).pnl, 250, 'a collected price always wins over a typed one');
    await user.delete(`/api/instruments/${id}/prices/${daysAgo(30)}`);
    assert.equal((await history(user, `instrument:${id}`))[10].pnl, 0);
  });

  test('A stock split found later rescales the holding instead of showing a crash', async () => {
    const user = await app.activeUser(admin, 'splitter');
    app.source.yahoo.SPLT = () => 1000;
    const id = app.instrument('moomoo', 'SPLT');
    await user.post('/api/transactions', trade(id, 'BUY', daysAgo(20), { money: 1000 }));
    assert.equal((await summary(user)).holdings[0].quantity, 1);
    app.source.splits.SPLT = [{ date: daysAgo(1), ratio: 10 }];
    app.source.yahoo.SPLT = () => 100;
    await app.portfolio.refreshAll();
    const { holdings, totals } = await summary(user);
    assert.equal(holdings[0].quantity, 10);
    assert.equal(totals.pnlUsd, 0);
    assert.ok((await history(user)).every((point) => near(point.pnl, 0)), 'the whole history is restated');
  });

  test('Scheduled refresh stores new points and survives a source outage', async () => {
    const user = await app.activeUser(admin, 'watcher');
    app.source.yahoo.WAVE = () => 100;
    await user.post('/api/transactions', trade(app.instrument('moomoo', 'WAVE'), 'BUY', daysAgo(15), { money: 1000 }));
    app.source.yahoo.WAVE = (date) => (date === TODAY ? 150 : 100);
    await app.portfolio.refreshAll();
    let data = await summary(user);
    assert.equal(data.totals.pnlUsd, 500);
    assert.equal(data.totals.dayChangeUsd, 500);
    assert.equal((await history(user, 'all', '1D')).length, 2);
    app.source.down = true;
    await app.portfolio.refreshAll();
    data = await summary(user);
    assert.equal(data.totals.pnlUsd, 500);
    const failing = (await admin.get('/api/admin/settings')).data.feeds.filter((feed) => feed.error);
    assert.ok(failing.length >= 2, 'administrators see which sources fail');
    const offline = await user.post('/api/transactions', trade(app.instrument('moomoo', 'WAVE'), 'BUY', daysAgo(200), { quantity: 1, money: 90 }));
    assert.equal(offline.status, 201, 'purchases can be recorded while a source is down');
    app.source.down = false;
    app.source.yahoo.WAVE = () => 100;
    await app.portfolio.refreshAll();
    assert.equal((await history(user))[1].pnl, 10, 'missing history is filled in afterwards');
  });

  test('Totals add up across platforms and foreign currencies', async () => {
    const user = await app.activeUser(admin, 'mixed');
    await user.post('/api/transactions', trade(app.instrument('moomoo', 'HKCO'), 'BUY', daysAgo(8), { money: 800 }));
    await user.post('/api/transactions', trade(app.instrument('fidelity', 'MSFT'), 'BUY', daysAgo(4), { quantity: 2, money: 100 }));
    const { totals, platforms } = await summary(user);
    assert.equal(platforms.find((item) => item.id === 'moomoo').investedUsd, 100);
    assert.equal(totals.investedUsd, 200);
    const points = await history(user);
    assert.equal(points.length, 9);
    assert.equal(points.at(-1).invested, 200);
    assert.equal((await history(user, 'platform:fidelity')).length, 5);
  });

  test('Exchange rates: few calls at a time, and days before the feed begins are asked for only once', async () => {
    const user = await app.activeUser(admin, 'veteran');
    const begins = daysAgo(300);
    app.source.khr = (date) => (date < begins ? null : 4100);
    const calls = () => app.source.calls.filter((url) => url.includes('exchange-rate')).length;
    let before = calls();
    const saved = await user.post('/api/transactions', trade(app.instrument('csx', 'GTI'), 'BUY', daysAgo(1500), { quantity: 1, money: 8000 }));
    assert.equal(saved.status, 201);
    assert.ok(calls() - before <= 20, `${calls() - before} calls`);
    for (let i = 0; i < 6; i++) await app.portfolio.refreshAll();
    before = calls();
    await app.portfolio.refreshAll();
    assert.equal(calls() - before, 1, 'once complete, only today is read again');
    const oldest = app.db.get("SELECT MIN(date) AS date FROM fx_rates WHERE currency = 'KHR'").date;
    assert.ok(oldest >= begins && oldest <= daysAgo(280), oldest);
    app.source.khr = () => 4000;
  });

  // Reads a route the way the interface does: progress events first, then the real status and body.
  const stream = async (user, method, url, body) => {
    const response = await user.call(method, url, body, { headers: { Accept: 'text/event-stream, application/json' } });
    if (!response.headers.get('content-type').includes('text/event-stream')) return { response, steps: [], end: null };
    const events = response.data.trim().split('\n\n').map((event) => JSON.parse(event.slice(6)));
    return { response, steps: events.slice(0, -1).map((event) => event.progress), end: events.at(-1) };
  };
  const rising = (steps) => steps.every((step, index) => step.label && step.percent >= 0 && step.percent <= 100 && (!index || step.percent >= steps[index - 1].percent));

  test('Progress: saving a purchase reports named steps up to 100% and then the normal answer', async () => {
    const user = await app.activeUser(admin, 'patient');
    const purchase = trade(app.instrument('csx', 'PPAP'), 'BUY', daysAgo(60), { quantity: 10, money: 140_000 });
    const { steps, end } = await stream(user, 'POST', '/api/transactions', purchase);
    assert.ok(rising(steps), JSON.stringify(steps));
    assert.equal(steps[0].percent, 0);
    assert.equal(steps.at(-1).percent, 100);
    assert.ok(steps.some((step) => /USD\/KHR exchange rates, \d+ of \d+/.test(step.label)));
    assert.ok(steps.some((step) => step.label.startsWith('Calculating')));
    assert.equal(end.status, 201);
    assert.equal((await user.get('/api/transactions')).data[0].id, end.body.id);
  });

  test('Progress: a failure keeps its status and message, whether it happens before or during the work', async () => {
    const user = await app.activeUser(admin, 'unlucky');
    const id = app.instrument('csx', 'PWSA');
    const during = await stream(user, 'POST', '/api/transactions', trade(id, 'WITHDRAW', daysAgo(5), { quantity: 1, money: 5000 }));
    assert.equal(during.end.status, 422);
    assert.equal(during.end.body.error.code, 'NOT_ENOUGH_HELD');
    const before = await stream(user, 'POST', '/api/transactions', { instrumentId: 999_999 });
    assert.equal(before.response.status, 404);
    assert.equal((await user.get('/api/transactions')).data.length, 0);
  });

  test('Progress: refreshing prices joins a running refresh and never names what others hold', async () => {
    const user = await app.activeUser(admin, 'curious');
    const [first, second] = await Promise.all([stream(user, 'POST', '/api/portfolio/refresh', {}), stream(admin, 'POST', '/api/portfolio/refresh', {})]);
    for (const { steps, end } of [first, second]) {
      assert.ok(rising(steps), JSON.stringify(steps));
      assert.equal(steps.at(-1).percent, 100);
      assert.deepEqual(end, { status: 200, body: { ok: true } });
      assert.doesNotMatch(JSON.stringify(steps), /WAVE|EDIT|SELL|SPLT|AAPL|MSFT/);
    }
    assert.deepEqual((await user.post('/api/portfolio/refresh')).data, { ok: true }, 'clients without progress support still get JSON');
  });

  const settled = async (user) => {
    for (let i = 0; i < 100; i++) {
      const jobs = (await user.get('/api/portfolio/jobs')).data;
      if (jobs.every((job) => job.state !== 'running')) return jobs;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error('the calculation never ended');
  };

  test('Background: the entry is saved at once, then every day from the purchase to today is calculated', async () => {
    const user = await app.activeUser(admin, 'hurried');
    app.source.yahoo.EDIT = (date) => (date < daysAgo(3) ? 100 : 130);
    const saved = await user.post('/api/transactions', { ...trade(app.instrument('moomoo', 'EDIT'), 'BUY', daysAgo(700), { quantity: 10, money: 1000 }), background: true });
    assert.equal(saved.status, 201);
    assert.equal(saved.data.job.symbol, 'EDIT');
    assert.equal((await user.get('/api/transactions')).data.length, 1);
    const [job] = await settled(user);
    assert.deepEqual([job.id, job.state, job.percent, job.message], [saved.data.job.id, 'done', 100, null]);
    const points = await history(user);
    assert.equal(points.length, 701);
    assert.equal(points[0].t, daysAgo(700));
    assert.equal(points.at(-1).pnl, 300);
    assert.equal((await admin.get('/api/portfolio/jobs')).data.some((item) => item.id === job.id), false, 'others do not see it');

    const id = saved.data.id;
    await user.put(`/api/transactions/${id}`, { ...trade(app.instrument('moomoo', 'EDIT'), 'BUY', daysAgo(10), { quantity: 10, money: 900 }), background: true });
    await settled(user);
    assert.equal((await history(user)).length, 11);
    assert.equal((await summary(user)).totals.pnlUsd, 400);
    const refused = await user.post('/api/transactions', { ...trade(app.instrument('moomoo', 'EDIT'), 'WITHDRAW', daysAgo(5), { quantity: 11, money: 900 }), background: true });
    assert.equal(refused.code, 'NOT_ENOUGH_HELD', 'rules are still checked before saving');
  });

  test('Background: several entries in a row share one calculation, and a source outage is reported without losing the entry', async () => {
    const user = await app.activeUser(admin, 'busy');
    const id = app.instrument('moomoo', 'SELL');
    const all = await Promise.all([30, 20, 10].map((days) => user.post('/api/transactions', { ...trade(id, 'BUY', daysAgo(days), { quantity: 1, money: 90 }), background: true })));
    assert.ok(all.every((item) => item.status === 201));
    await settled(user);
    assert.equal((await summary(user)).totals.pnlUsd, 30);
    app.source.down = true;
    await user.post('/api/transactions', { ...trade(app.instrument('fidelity', 'NVDA'), 'BUY', daysAgo(30), { quantity: 1, money: 90 }), background: true });
    const failed = (await settled(user)).find((job) => job.symbol === 'NVDA');
    app.source.down = false;
    assert.equal(failed.state, 'failed');
    assert.match(failed.message, /saved.*tried again/);
    assert.equal((await user.get('/api/transactions')).data.length, 4);
  });

  test('Time: seconds are kept and used for the coin price, and the older HH:MM form still works', async () => {
    const user = await app.activeUser(admin, 'precise');
    const id = app.instrument('binance', 'BTC');
    const at = `${daysAgo(5)}T03:00:45.000Z`;
    const quote = (await user.get(`/api/instruments/${id}/quote?date=${daysAgo(5)}&time=10:00:45&at=${at}`)).data;
    assert.equal(quote.asOf, at);
    await user.post('/api/transactions', { ...trade(id, 'BUY', daysAgo(5), { money: 500 }), time: '10:00:45', at });
    await user.post('/api/transactions', trade(id, 'BUY', daysAgo(4), { money: 500 }));
    assert.deepEqual((await user.get('/api/transactions')).data.map((row) => row.time), ['10:00', '10:00:45']);
    for (const time of ['24:00:00', '10:00:60', '10:00 PM']) assert.equal((await user.post('/api/transactions', { ...trade(id, 'BUY', daysAgo(4), { money: 5 }), time })).status, 400, time);
  });

  test('Photo: words from a photo are matched to investments, and odd input is harmless', async () => {
    const { data } = await admin.post('/api/instruments/match', { symbols: ['ABC', "X' OR 1=1", 7], words: ['nvidia', '%%%%'] });
    assert.ok(data.some((row) => row.platform === 'csx' && row.symbol === 'ABC'));
    assert.ok(data.some((row) => row.symbol === 'NVDA'));
    assert.ok(data.every((row) => row.symbol === 'ABC' || /^nvidia/i.test(row.name)));
    assert.equal((await admin.post('/api/instruments/match', { symbols: 'ABC' })).status, 400);
  });
});
