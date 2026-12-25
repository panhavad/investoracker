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
});
