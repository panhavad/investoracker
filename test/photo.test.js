import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseInstrument, readTrade } from '../client/src/photo-text.js';
import { readTime } from '../client/src/format.js';
import { thin } from '../client/src/thin.js';

const today = '2026-12-25';
const read = (text) => readTrade(text, { today });
const pick = ({ platform, type, date, time, quantity, price, money, fee }) => ({ platform, type, date, time, quantity, price, money, fee });
const listing = (id, platform, symbol, name, rank = 1) => ({ id, platform, symbol, name, rank });

test('Photo: Binance order details, fee in another coin is not taken as money', () => {
  const result = read(`9:41
Order Details
BTC/USDT
Limit / Buy
Status Filled
Order No. 25683920174
Filled / Amount 0.00686 / 0.00686
Avg. / Price 73,217.33 / 73,300.00
Fee 0.00000686 BTC
Total 502.27 USDT
Create Time 2024-03-14 10:28:02
Filled Time 2024-03-14 10:30:45`);
  assert.deepEqual(pick(result), { platform: 'binance', type: 'BUY', date: '2024-03-14', time: '10:30:45', quantity: 0.00686, price: 73217.33, money: 502.27, fee: null });
  assert.equal(result.feeUnit, 'BTC');
  assert.equal(result.symbols[0].symbol, 'BTC');
  assert.equal(result.several, false);
});

test('Photo: Moomoo order with labels above their values, and US time is reported', () => {
  const result = read(`NVDA NVIDIA
Buy Filled
Filled Qty Avg Price
12 88.5
Amount US$1,062.00
Commission US$0.99
Filled Time 2024/05/01 09:45:12 ET`);
  assert.deepEqual(pick(result), { platform: null, type: 'BUY', date: '2024-05-01', time: '09:45:12', quantity: 12, price: 88.5, money: 1062, fee: 0.99 });
  assert.equal(result.zone, 'ET');
});

test('Photo: Fidelity confirmation uses month first and ignores the settlement date', () => {
  const result = read(`Fidelity NetBenefits
You Bought
FIDELITY 500 INDEX FUND (FXAIX)
Settlement Date 08/06/2024
Trade Date 08/05/2024
Shares 10.375
Price $192.76
Amount $1,999.89`);
  assert.deepEqual(pick(result), { platform: 'fidelity', type: 'BUY', date: '2024-08-05', time: null, quantity: 10.375, price: 192.76, money: 1999.89, fee: null });
  assert.equal(result.symbols[0].symbol, 'FXAIX');
});

test('Photo: Cambodian order in riel, sold, day first', () => {
  const result = read(`Cambodia Securities Exchange
Stock: ABC
Side: SELL
Trade Date: 16/12/2026 14:05:33
Matched Price 10,020 KHR
Matched Volume 400
Total Value 4,008,000 KHR
Brokerage Fee 16,032 KHR`);
  assert.deepEqual(pick(result), { platform: 'csx', type: 'WITHDRAW', date: '2026-12-16', time: '14:05:33', quantity: 400, price: 10020, money: 4008000, fee: 16032 });
  assert.equal(result.currency, 'KHR');
});

test('Photo: a sentence is enough, and money is calculated from quantity and price', () => {
  const result = read('Mar 14, 2024 3:05 PM\nBought 10 AAPL @ $172.50');
  assert.deepEqual(pick(result), { platform: null, type: 'BUY', date: '2024-03-14', time: '15:05:00', quantity: 10, price: 172.5, money: 1725, fee: null });
});

test('Photo: unclear or missing parts are said, not invented', () => {
  assert.equal(read('Trade date 03/04/2025').dateUnsure, true);
  assert.equal(read('Trade date 25/12/2027').date, null, 'dates in the future are ignored');
  assert.equal(read('Qty 10\nPrice 20\nTotal 900').unsure, true);
  assert.equal(read('BTC/USDT Buy 2024-03-14\nETH/USDT Buy 2024-03-18').several, true);
  const empty = read('a cat on a sofa');
  assert.deepEqual([empty.date, empty.time, empty.quantity, empty.money, empty.type], [null, null, null, null, null]);
});

test('Photo: the investment is chosen only when it is clear', () => {
  const nvda = read('NVDA NVIDIA\nBuy\nQty 1');
  const both = [listing(1, 'moomoo', 'NVDA', 'NVIDIA Corporation', 3), listing(2, 'fidelity', 'NVDA', 'NVIDIA Corporation', 103)];
  assert.equal(chooseInstrument(nvda, both).instrument, undefined, 'two platforms offer it, so the user decides');
  assert.equal(chooseInstrument(nvda, both, { platform: 'fidelity' }).instrument.id, 2);
  assert.equal(chooseInstrument(nvda, both).query, 'NVDA');
  const named = read('ACLEDA Bank Plc.\nBuy 100 shares\nKHR 10,000');
  assert.equal(chooseInstrument(named, [listing(5, 'csx', 'ABC', 'ACLEDA Bank Plc.')]).instrument.id, 5);
  assert.deepEqual(chooseInstrument(read('hello'), []), { platform: null, query: '' });
});

test('Time field: 24-hour with seconds, forgiving about how it is typed', () => {
  for (const [typed, expected] of [['14:30:05', '14:30:05'], ['14:30', '14:30:00'], ['143005', '14:30:05'], ['9:05', '09:05:00'], ['2:05 pm', '14:05:00'], ['12:00:01 am', '00:00:01'], ['24:00', null], ['10:60', null], ['soon', null]]) {
    assert.equal(readTime(typed), expected, typed);
  }
});

test('Chart: long histories are drawn with fewer points but keep peaks, dips, both ends and trade days', () => {
  const rows = Array.from({ length: 4300 }, (_, i) => ({ t: `d${i}`, pnl: i === 2000 ? 9999 : i === 3001 ? -9999 : Math.sin(i / 50) * 100 }));
  const drawn = thin(rows, ['d1234']);
  assert.ok(drawn.length <= 610, String(drawn.length));
  for (const t of ['d0', 'd1234', 'd2000', 'd3001', 'd4299']) assert.ok(drawn.some((row) => row.t === t), t);
  assert.equal(thin(rows.slice(0, 500)).length, 500);
});
