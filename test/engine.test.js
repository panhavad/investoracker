import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPoints, findOverdraw, quantityAt, splitFactor } from '../server/engine.js';
import { addDuration } from '../server/http.js';
import { parseSymbolFile } from '../server/market/providers.js';
import { totpCode, verifyTotp } from '../server/crypto.js';
import { parsePrices } from '../client/src/prices.js';

let nextId = 1;
const t = (type, date, quantity, money, fee = 0) => ({ id: nextId++, type, trade_date: date, traded_at: `${date}T03:00:00.000Z`, quantity, money, fee });
const market = (date, close) => ({ date, close, source: 'market' });

test('Profit engine: one point per day, weekends carry the last close', () => {
  const points = buildPoints({ trades: [t('BUY', '2025-01-03', 10, 1000)], prices: [market('2025-01-03', 100), market('2025-01-06', 110)], to: '2025-01-07' });
  assert.deepEqual(points.map((p) => [p.date, p.value, p.pnl, p.source]), [
    ['2025-01-03', 1000, 0, 'market'], ['2025-01-04', 1000, 0, 'carried'], ['2025-01-05', 1000, 0, 'carried'], ['2025-01-06', 1100, 100, 'market'], ['2025-01-07', 1100, 100, 'carried'],
  ]);
});

test('Profit engine: a withdrawal keeps earlier profit and lowers the remaining cost', () => {
  const last = buildPoints({
    trades: [t('BUY', '2025-01-01', 10, 1000, 10), t('BUY', '2025-01-02', 10, 2000), t('WITHDRAW', '2025-01-03', 5, 1000, 4)],
    prices: [market('2025-01-01', 100), market('2025-01-02', 200)], to: '2025-01-03',
  }).at(-1);
  assert.equal(last.quantity, 15);
  assert.equal(last.invested, 3010);
  assert.equal(last.withdrawn, 996);
  assert.equal(last.cost, 3010 * 0.75);
  assert.equal(last.pnl, 15 * 200 + 996 - 3010);
});

test('Profit engine: withdrawing everything freezes the result', () => {
  const points = buildPoints({ trades: [t('BUY', '2025-01-01', 0.1 + 0.2, 300), t('WITHDRAW', '2025-01-02', 0.3, 360)], prices: [market('2025-01-01', 1000), market('2025-01-03', 9999)], to: '2025-01-03' });
  assert.equal(points.at(-1).quantity, 0);
  assert.equal(points.at(-1).value, 0);
  assert.equal(points.at(-1).pnl, 60);
});

test('Profit engine: shares bought before a split are scaled, shares bought on or after it are not', () => {
  const splits = [{ date: '2025-01-03', ratio: 10 }];
  assert.equal(splitFactor(splits, '2025-01-02'), 10);
  assert.equal(splitFactor(splits, '2025-01-03'), 1);
  const points = buildPoints({ trades: [t('BUY', '2025-01-01', 1, 1000), t('BUY', '2025-01-03', 5, 500)], prices: [market('2025-01-01', 100), market('2025-01-04', 120)], splits, to: '2025-01-04' });
  assert.equal(points[0].value, 1000);
  assert.equal(points.at(-1).quantity, 15);
  assert.equal(points.at(-1).pnl, 300);
  assert.equal(quantityAt([t('BUY', '2025-01-01', 1, 1000)], splits, '2025-01-02T03:00:00.000Z', '2025-01-02'), 1);
});

test('Profit engine: exchange rates apply on the day money moved, and without prices the trade price is used', () => {
  const rates = { '2025-01-01': 1 / 4000, '2025-01-02': 1 / 5000 };
  const points = buildPoints({ trades: [t('BUY', '2025-01-01', 10, 40_000)], prices: [], usdRate: (date) => rates[date], to: '2025-01-02' });
  assert.equal(points[0].source, 'trade');
  assert.equal(points[0].pnlUsd, 0);
  assert.equal(points[1].pnl, 0);
  assert.equal(points[1].pnlUsd, -2);
});

test('Profit engine: overdraw is found at the date it happens, regardless of entry order', () => {
  const buy = t('BUY', '2025-02-01', 5, 500);
  assert.equal(findOverdraw([buy, t('WITHDRAW', '2025-01-15', 1, 100)]), '2025-01-15');
  assert.equal(findOverdraw([t('WITHDRAW', '2025-03-01', 5, 100), buy]), null);
});

test('Durations: months clamp to the last day and leap years are respected', () => {
  assert.equal(addDuration('2027-01-31T10:00:00.000Z', 1, 'month'), '2027-02-28T10:00:00.000Z');
  assert.equal(addDuration('2028-02-29T00:00:00.000Z', 1, 'year'), '2029-02-28T00:00:00.000Z');
  assert.equal(addDuration('2026-12-25T00:00:00.000Z', 2, 'week'), '2027-01-08T00:00:00.000Z');
});

test('Authenticator codes match RFC 6238 and cannot be replayed', () => {
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assert.equal(totpCode(secret, Math.floor(59 / 30)), '287082');
  assert.equal(totpCode(secret, Math.floor(1111111109 / 30)), '081804');
  const step = verifyTotp(secret, '287082', 0, 59_000);
  assert.equal(step, 1);
  assert.equal(verifyTotp(secret, '287082', step, 59_000), 0);
});

test('US listing file: test issues are skipped and share classes map to the price source format', () => {
  const rows = parseSymbolFile('ACT Symbol|Security Name|Exchange|CQS Symbol|ETF|Round Lot Size|Test Issue|NASDAQ Symbol\nBRK.B|Berkshire Hathaway Inc. Common Stock|N|BRK.B|N|100|N|BRK.B\nZTEST|Test|N|Z|N|100|Y|Z\nVOO|Vanguard S&P 500 ETF|P|VOO|Y|100|N|VOO\nFile Creation Time: 1224|||||||');
  assert.deepEqual(rows.map((row) => [row.symbol, row.providerSymbol, row.name, row.type, row.exchange]), [['BRK.B', 'BRK-B', 'Berkshire Hathaway Inc.', 'Stock', 'NYSE'], ['VOO', 'VOO', 'Vanguard S&P 500 ETF', 'ETF', 'NYSE Arca']]);
});

test('Price import: plain lines, exchange exports with headers, quoted thousands and day-first dates', () => {
  assert.deepEqual(parsePrices('2025-01-15,9800\n15/02/2025;9900'), [{ date: '2025-01-15', close: 9800 }, { date: '2025-02-15', close: 9900 }]);
  assert.deepEqual(parsePrices('No,Trade Date,Open,Closing Price\n1,2025/1/5,"9,700","10,020"'), [{ date: '2025-01-05', close: 10020 }]);
  assert.deepEqual(parsePrices('年月日,基準価額(円),純資産総額（百万円）,分配金,決算期\n2026年12月24日,36976,14534533,,'), [{ date: '2026-12-24', close: 36976 }]);
  assert.deepEqual(parsePrices('iFree 225\n基準日,基準価額(円),基準価額（分配金再投資）(円)\n2018/10/31,"10,077",10100'), [{ date: '2018-10-31', close: 10077 }]);
  assert.throws(() => parsePrices('2025-01-15,abc'), /Line 1/);
});
