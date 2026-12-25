import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import { daysAgo, jpxFile, near, startApp, trade, TODAY } from './helpers.js';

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
    assert.ok(steps.some((step) => /^Collecting (PPAP daily prices since|USD\/KHR exchange rates, \d+ of)/.test(step.label)));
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

  test('Fees: a percentage is applied to the money and remembered as a percentage', async () => {
    const user = await app.activeUser(admin, 'percent');
    const id = app.instrument('csx', 'ABC');
    const saved = await user.post('/api/transactions', trade(id, 'BUY', daysAgo(2), { quantity: 100, money: 1_000_000, feePercent: 0.4 }));
    let [row] = (await user.get('/api/transactions')).data;
    assert.deepEqual([row.fee, row.feePercent], [4000, 0.4]);
    await user.put(`/api/transactions/${saved.data.id}`, trade(id, 'BUY', daysAgo(2), { quantity: 100, money: 1_000_000, fee: 2500 }));
    [row] = (await user.get('/api/transactions')).data;
    assert.deepEqual([row.fee, row.feePercent], [2500, null]);
    assert.equal((await user.post('/api/transactions', trade(id, 'BUY', daysAgo(2), { quantity: 1, money: 100, feePercent: 101 }))).status, 400);
  });
});

describe('Cambodian prices', () => {
  test('Month-end history and today\'s price come from companiesmarketcap.com, exact closes from the official feed', async () => {
    const app = await startApp();
    try {
      const admin = await app.signUp('owner');
      const history = [[daysAgo(400), 8990, 4091], [daysAgo(370), 9500, 4061.37], [daysAgo(340), 9810, 4027]];
      app.source.khr = (date) => (date < daysAgo(100) ? null : 4000);
      app.source.site = { ABC: { usd: 2.5, history }, PWSA: { usd: 1.8, history }, GTI: { usd: 2, history }, FRESH: { usd: 1, history } };
      app.source.csx = ['ABC 10,000', 'PWSA 6,000', 'GTI 8,000', 'JSL 2,000'].map((row) => ({ stock: row.split(' ')[0], close: row.split(' ')[1], created_at: `${daysAgo(9)}T17:30:00+07:00` }));
      app.db.run("DELETE FROM prices WHERE series LIKE 'csx:%'");
      app.db.run("DELETE FROM quotes WHERE series LIKE 'csx:%'");
      const marketTime = Date.now;
      Date.now = () => marketTime() + 11 * 60_000;
      await app.market.refreshCsx();
      const id = app.instrument('csx', 'ABC');
      await admin.post('/api/transactions', trade(id, 'BUY', daysAgo(400), { quantity: 100, money: 900_000 }));
      Date.now = marketTime;
      const points = (await admin.get(`/api/portfolio/history?scope=instrument:${id}&range=ALL`)).data;
      assert.equal(points[0].price, 8990, 'the exact riel close is recovered from dollars');
      assert.ok(Math.abs(points[30].price - 9500) <= 30, `between two known rates: ${points[30].price}`);
      assert.equal(points[60].price, 9810);
      assert.ok(Math.abs(points[0].invested - 900_000 / 4091) < 0.01, 'days before the official rates use the rate of that month');
      const close = (symbol, date) => app.db.get('SELECT close FROM prices WHERE series = ? AND date = ?', `csx:${symbol}`, date)?.close;
      assert.equal(close('ABC', daysAgo(9)), 10_000, 'official closes stay exact');
      const weekday = new Date(`${TODAY}T00:00:00Z`).getUTCDay() % 6 !== 0;
      if (weekday) {
        assert.equal(close('ABC', TODAY), 10_000, 'a price that did not move keeps its exact close');
        assert.equal(close('PWSA', TODAY), 7200, 'a price that moved is converted');
      }
      assert.equal(close('JSL', daysAgo(9)), 2000, 'companies the site does not list still have the official feed');
      assert.equal(app.db.get("SELECT name FROM instruments WHERE symbol = 'FRESH'").name, 'FRESH & Co');
      const pages = () => app.source.calls.filter((url) => url.includes('companiesmarketcap.com')).length;
      const before = pages();
      for (let i = 0; i < 5; i++) await app.portfolio.refreshAll();
      assert.ok(pages() - before <= 1, 'refreshing often does not load the site often');
    } finally {
      await app.close();
    }
  });

  test('The official feed carries on alone when the site cannot be read', async () => {
    const app = await startApp();
    try {
      const admin = await app.signUp('owner');
      const id = app.instrument('csx', 'ABC');
      await admin.post('/api/transactions', trade(id, 'BUY', daysAgo(2), { quantity: 1, money: 9000 }));
      assert.equal((await admin.get('/api/portfolio/summary')).data.holdings[0].price, 10_000);
      const feeds = (await admin.get('/api/admin/settings')).data.feeds;
      assert.ok(feeds.find((feed) => feed.label.includes('companiesmarketcap')).error);
      assert.equal(feeds.find((feed) => feed.label.includes('open data')).error, null);
    } finally {
      await app.close();
    }
  });
});

describe('Moomoo Japan', () => {
  let app;
  let user;
  // The yen fell from 100 to 150 per dollar 20 days ago.
  before(async () => {
    app = await startApp();
    app.source.fx = (currency, date) => (currency === 'JPY' ? (date < daysAgo(20) ? 100 : 150) : 8);
    app.source.yahoo['7203.T'] = () => 3000;
    app.source.yahoo.AAPL = () => 100;
    user = await app.signUp('owner');
  });
  after(() => app.close());
  const summary = async (currency = 'USD') => (await user.get(`/api/portfolio/summary?currency=${currency}`)).data;

  test('Tokyo shares have their own list, taken from the official JPX file', async () => {
    const rows = Array.from({ length: 1200 }, (_, i) => ['20261130', String(2000 + i), `COMPANY ${i} CO.,LTD.`, 'Prime Market (Domestic)']);
    app.source.jpx = jpxFile([...rows, ['20261130', '130A', 'Veritas In Silico Inc.', 'Growth Market(Domestic)'], ['20261130', '1489', 'NEXT FUNDS High Dividend & More', 'ETFs/ ETNs'], ['20261130', '9999', 'HIDDEN', 'PRO Market']]);
    await app.market.refreshCatalog({ force: true });
    const list = async (query) => (await user.get(`/api/instruments?platform=moomoo&${query}`)).data.items;
    const japan = await list('market=JP');
    assert.equal(japan[0].symbol, '7203.T');
    assert.ok(japan.every((item) => item.currency === 'JPY'));
    assert.ok((await list('market=US')).every((item) => item.currency === 'USD'));
    assert.deepEqual((await list('market=JP&q=130A')).map((item) => [item.symbol, item.name]), [['130A.T', 'Veritas In Silico Inc.']]);
    assert.deepEqual((await list('market=JP&q=High+Dividend')).map((item) => [item.name, item.type]), [['NEXT FUNDS High Dividend & More', 'ETF']]);
    assert.equal((await list('market=JP&q=2005'))[0].name, 'Company 5 Co.,Ltd.');
    assert.equal((await list('market=JP&q=9999')).length, 0);
    assert.equal((await user.get('/api/instruments?platform=csx&market=JP')).status, 400);
  });

  test('Moomoo funds: Japanese funds are found in English, priced per 10,000 units and never mixed up between companies', async () => {
    const [mufg, other] = ['三菱UFJアセットマネジメント株式会社', '大和アセットマネジメント株式会社'];
    const filler = Array.from({ length: 600 }, (_, i) => [`99${String(i).padStart(6, '0')}`, `予備ファンド${i}`, other]);
    const nav = (date) => ([0, 6].includes(new Date(date).getUTCDay()) ? 0 : date <= daysAgo(300) ? 20_000 : 30_000);
    app.source.funds = {
      offered: [['eMAXIS Slim 全世界株式(オール・カントリー)', mufg], ['インデックスファンド225', other], ['毎月分配ファンド', other], ...filler.slice(0, 100).map(([, name]) => [name, other])],
      codes: [['0331418A', 'ｅＭＡＸＩＳ　Ｓｌｉｍ　全世界株式（オール・カントリー）', mufg], ['02311881', 'インデックスファンド２２５', other], ...filler],
      mufg: { '0331418A': { name: 'ｅＭＡＸＩＳ Ｓｌｉｍ 全世界株式（オール・カントリー）', nav, size: 9 }, '03311865': { name: 'インデックスファンド２２５', nav }, ...Object.fromEntries(filler.slice(0, 120).map(([code]) => [code, { name: code, nav }])) },
    };
    await app.market.refreshCatalog({ force: true });
    const list = async (query) => (await user.get(`/api/instruments?platform=moomoo&${query}`)).data.items;
    const [fund] = await list('type=fund&q=emaxis+all+country');
    assert.deepEqual([fund.symbol, fund.currency, fund.priceUnits, fund.type], ['0331418A', 'JPY', 10_000, 'Mutual fund']);
    assert.equal((await list(`q=${encodeURIComponent('ｅＭＡＸＩＳ 全世界')}`))[0].symbol, '0331418A');
    assert.ok((await list('type=fund')).every((item) => item.type === 'Mutual fund'));
    assert.equal((await user.get('/api/instruments?platform=moomoo&type=x')).status, 400);

    // The same name at another company keeps its own code and does not get the other fund's prices.
    const [namesake] = await list(`q=${encodeURIComponent('インデックスファンド225')}`);
    assert.equal(namesake.symbol, '02311881');
    assert.equal((await user.get(`/api/instruments/${namesake.id}`)).data.ownPrices, true);
    const [uncoded] = await list(`q=${encodeURIComponent('毎月分配')}`);
    assert.match(uncoded.symbol, /^MF[0-9A-F]{6}$/);
    await app.market.refreshCatalog({ force: true });
    assert.equal((await list(`q=${encodeURIComponent('毎月分配')}`)).length, 1);

    const holder = await app.activeUser(user, 'funds');
    const dayFrom = (days, wanted) => Array.from({ length: 7 }, (_, i) => daysAgo(days + i)).find((date) => wanted.includes(new Date(date).getUTCDay()));
    const bought = dayFrom(400, [1, 2, 3, 4, 5]);
    const before = app.source.calls.length;
    assert.equal((await holder.post('/api/transactions', trade(fund.id, 'BUY', bought, { money: 100_000 }))).status, 201);
    const calls = app.source.calls.slice(before).filter((url) => url.includes('mufg'));
    assert.ok(calls.length < 160, `${calls.length} calls for more than a year`);
    const [row] = (await holder.get('/api/portfolio/summary')).data.holdings;
    assert.deepEqual([row.quantity, row.priceUnits, near(row.price, 3, 1e-9), row.value], [50_000, 10_000, true, 150_000]);

    // A purchase on a day that is still weekly gets the price of that very day, and refreshing completes the rest.
    app.source.funds.mufg['0331418A'].nav = (date) => nav(date) && nav(date) + Number(date.slice(8));
    const later = dayFrom(203, [1, 2, 3, 4]);
    const quote = (await holder.get(`/api/instruments/${fund.id}/quote?date=${later}&time=10:00&at=${later}T03:00:00.000Z`)).data;
    assert.ok(near(quote.price * 10_000, 30_000 + Number(later.slice(8)), 0.001) && quote.asOf === later);
    for (let pass = 0; pass < 9; pass++) await app.portfolio.refreshAll();
    const stored = app.db.get("SELECT COUNT(*) AS n FROM prices WHERE series = 'mufg:0331418A' AND date >= ?", bought).n;
    const weekdays = Array.from({ length: 408 }, (_, i) => daysAgo(i)).filter((date) => date >= bought && nav(date)).length;
    assert.ok(stored >= weekdays - 1, `${stored} of ${weekdays}`);

    // Without an open source the fund is worth what was paid, until its holder adds prices.
    await holder.post('/api/transactions', trade(namesake.id, 'BUY', daysAgo(20), { money: 50_000, quantity: 25_000 }));
    const own = async () => (await holder.get('/api/portfolio/summary')).data.holdings.find((item) => item.symbol === '02311881');
    assert.deepEqual([(await own()).value, (await own()).priceSource], [50_000, 'trade']);
    await holder.post(`/api/instruments/${namesake.id}/prices`, { prices: [{ date: daysAgo(3), close: 2.4 }] });
    assert.deepEqual([Math.round((await own()).value), (await own()).priceAsOf], [60_000, daysAgo(3)]);
  });

  test('Moomoo funds elsewhere: search asks for the real currency and still leaves out unlisted shares', async () => {
    app.source.yahoo['0P0001.HK'] = () => 8;
    const { items } = (await user.get('/api/instruments?platform=moomoo&q=income+fund&type=fund')).data;
    assert.deepEqual(items.map((item) => [item.symbol, item.currency]).sort(), [['0P0001.HK', 'USD'], ['INCFX', 'USD']]);
    assert.equal((await user.get('/api/instruments?platform=moomoo&q=OTCINC')).data.items.length, 0);
  });

  test('In yen, a fallen yen is profit on US shares and no change on Tokyo shares', async () => {
    await user.post('/api/transactions', trade(app.instrument('moomoo', '7203.T'), 'BUY', daysAgo(30), { quantity: 100, money: 300_000 }));
    await user.post('/api/transactions', trade(app.instrument('moomoo', 'AAPL'), 'BUY', daysAgo(30), { quantity: 10, money: 1000 }));
    const of = (data, symbol) => data.holdings.find((row) => row.symbol === symbol);
    const usd = await summary();
    assert.deepEqual([of(usd, '7203.T').investedUsd, Math.round(of(usd, '7203.T').pnlUsd), of(usd, 'AAPL').pnlUsd], [3000, -1000, 0]);
    const jpy = await summary('JPY');
    assert.equal(jpy.currency, 'JPY');
    assert.ok(jpy.currencies.includes('JPY'));
    assert.deepEqual([of(jpy, '7203.T').investedUsd, Math.round(of(jpy, '7203.T').pnlUsd)], [300_000, 0]);
    assert.deepEqual([Math.round(of(jpy, 'AAPL').investedUsd), Math.round(of(jpy, 'AAPL').pnlUsd)], [100_000, 50_000]);
    const chart = (await user.get('/api/portfolio/history?scope=all&range=ALL&currency=JPY')).data;
    assert.equal(chart.length, 31);
    assert.deepEqual([Math.round(chart[0].pnl), Math.round(chart.at(-1).pnl)], [0, 50_000]);
    const today = (await user.get('/api/portfolio/history?scope=platform:moomoo&range=1D&currency=JPY')).data;
    assert.equal(Math.round(today.at(-1).pnl), 50_000);
    assert.equal((await user.get('/api/portfolio/summary?currency=EUR')).status, 400);
  });

  test('US shares paid in yen are converted at the rate of that day and stay in yen when edited', async () => {
    const id = app.instrument('moomoo', 'MSFT');
    const saved = await user.post('/api/transactions', trade(id, 'BUY', daysAgo(30), { money: 50_000, paidIn: 'JPY', fee: 500 }));
    let [row] = (await user.get(`/api/transactions?instrumentId=${id}`)).data;
    assert.deepEqual([row.money, row.fee, row.quantity, row.paidCurrency, row.paidMoney, row.paidFee], [500, 5, 10, 'JPY', 50_000, 500]);
    await user.put(`/api/transactions/${saved.data.id}`, trade(id, 'BUY', daysAgo(10), { quantity: 10, paidIn: 'JPY', feePercent: 0.1 }));
    [row] = (await user.get(`/api/transactions?instrumentId=${id}`)).data;
    assert.deepEqual([row.money, row.paidMoney, Math.round(row.paidFee), row.feePercent], [500, 75_000, 75, 0.1]);
    await user.put(`/api/transactions/${saved.data.id}`, trade(id, 'BUY', daysAgo(10), { quantity: 10, money: 480 }));
    [row] = (await user.get(`/api/transactions?instrumentId=${id}`)).data;
    assert.deepEqual([row.money, row.paidCurrency, row.paidMoney], [480, null, null]);
    const quote = (await user.get(`/api/instruments/${id}/quote?date=${daysAgo(10)}&time=10:00:00&at=${daysAgo(10)}T03:00:00.000Z&paidIn=JPY`)).data;
    assert.deepEqual([quote.price, quote.paidRate], [50, 150]);
    assert.equal((await user.post('/api/transactions', trade(id, 'BUY', daysAgo(5), { money: 5, paidIn: 'EUR' }))).status, 400);
  });
});
