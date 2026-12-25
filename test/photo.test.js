import { inUnits } from '../client/src/photo-text.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseInstrument, combine, combineTrades, fillGaps, layout, readTrade, readTrades, withFee } from '../client/src/photo-text.js';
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

const csx = [listing(1, 'csx', 'ABC', 'ACLEDA Bank Plc.', 1), listing(2, 'csx', 'PWSA', 'Phnom Penh Water Supply Authority', 2), listing(3, 'csx', 'PPAP', 'Phnom Penh Autonomous Port', 3)];
const many = (text, matches, options = {}) => readTrades(text, matches, { today, ...options }).map(({ symbol, read: row, instrument }) => ({ symbol, id: instrument?.id, type: row.type, date: row.date, time: row.time, quantity: row.quantity, price: row.price, money: row.money, fee: row.fee ?? (row.feePercent === null ? null : `${row.feePercent}%`) }));

test('Photo: fees are taken as printed, in money or in percent', () => {
  assert.deepEqual([read('Fee 0.35%\nTotal 1,000 KHR').fee, read('Fee 0.35%\nTotal 1,000 KHR').feePercent], [null, 0.35]);
  assert.deepEqual([read('Commission (0.35%) 14,028 KHR').fee, read('Commission (0.35%) 14,028 KHR').feePercent], [14028, null], 'the amount that was charged wins');
  assert.deepEqual([read('Commission Rate 0.4 %\nCommission 16,000 KHR').fee, read('Commission Rate 0.4 %\nCommission 16,000 KHR').feePercent], [16000, null]);
  const coin = withFee(read('BTC/USDT Buy\nFilled 0.5\nAvg Price 60,000\nFee 0.0005 BTC'), 'BTC');
  assert.deepEqual([coin.fee, coin.feeUnit, coin.feeConverted], [30, null, 'BTC']);
  assert.equal(withFee(read('BTC/USDT Buy\nPrice 60,000\nFee 0.01 BNB'), 'BTC').fee, null, 'a fee in another coin is not guessed');
});

test('Photo: "Current Security" on a CSX screen is the number of shares', () => {
  const result = read('CSX\nABC\nCurrent Security 400\nAvg Price 9,500\nMarket Price 10,020\nMarket Value 4,008,000');
  assert.deepEqual([result.quantity, result.price, result.money], [400, 9500, 3800000]);
});

test('Photo: a CSX holdings table gives one entry per share, with the price that was paid', () => {
  const rows = many(`My Portfolio                                      KHR
Stock      Current        Average       Market        Market          P/L
           Security       Price         Price         Value
ABC        400            9,500         10,020        4,008,000       +5.47%
PWSA       1,250          7,040         6,720         8,400,000       -4.55%
PPAP       60             13,900        14,700        882,000         +5.76%`, csx);
  assert.deepEqual(rows, [
    { symbol: 'ABC', id: 1, type: null, date: null, time: null, quantity: 400, price: 9500, money: 3800000, fee: null },
    { symbol: 'PWSA', id: 2, type: null, date: null, time: null, quantity: 1250, price: 7040, money: 8800000, fee: null },
    { symbol: 'PPAP', id: 3, type: null, date: null, time: null, quantity: 60, price: 13900, money: 834000, fee: null },
  ]);
});

test('Photo: headings damaged by a bad photo are still understood', () => {
  const rows = many(`CSX Portfolio
              Current      1g      Market
              Security     Pri      Price       P/L
ABC           400       9,500     10,020     +5.47%
PWSA          1,250     7,040      6,720     -4.55%`, csx);
  assert.deepEqual(rows.map((row) => [row.symbol, row.quantity, row.price]), [['ABC', 400, 9500], ['PWSA', 1250, 7040]]);
});

test('Photo: CSX holdings shown as cards, named by company', () => {
  const rows = many(`ACLEDA Bank Plc.
Current Security 400
Avg Price 9,500 KHR
Phnom Penh Autonomous Port
Current Security 60
Avg Price 13,900 KHR`, csx, { platform: 'csx' });
  assert.deepEqual(rows.map((row) => [row.symbol, row.quantity, row.money]), [['ABC', 400, 3800000], ['PPAP', 60, 834000]]);
});

test('Photo: a Binance order history gives every order with its own date, side and fee', () => {
  const coins = [listing(10, 'binance', 'BTC', 'Bitcoin'), listing(11, 'binance', 'ETH', 'Ethereum'), listing(12, 'binance', 'SOL', 'Solana')];
  const rows = many(`Order History
BTC/USDT                         2024-03-14 10:30:45
Limit / Buy                      Filled
Avg. Price                       73,217.33
Filled                           0.00686
Fee                              0.50 USDT
ETH/USDT                         2024-05-02 08:15:09
Market / Sell                    Filled
Avg. Price                       2,950.00
Filled                           0.4
BTC/USDT                         2024-06-20 21:05:00
Limit / Buy                      Filled
Avg. Price                       65,000.00
Filled                           0.01
Fee                              0.00001 BTC`, coins);
  assert.deepEqual(rows.map((row) => [row.id, row.type, row.date, row.time, row.quantity, row.money, row.fee]), [
    [10, 'BUY', '2024-03-14', '10:30:45', 0.00686, 502.27, 0.5], [11, 'WITHDRAW', '2024-05-02', '08:15:09', 0.4, 1180, null], [10, 'BUY', '2024-06-20', '21:05:00', 0.01, 650, 0.65],
  ]);
});

test('Photo: a Moomoo table with stacked columns, and one platform question for all rows', () => {
  const both = ['moomoo', 'fidelity'].flatMap((platform, i) => [listing(20 + i, platform, 'NVDA', 'NVIDIA Corporation', 3), listing(30 + i, platform, 'AAPL', 'Apple Inc.', 1)]);
  const text = `Name            Market Value/Qty      Price/Cost        P/L
AAPL            3,456.70              345.67            +720.70
Apple           10                    273.60            +26.34%
NVDA            1,701.96              141.83            +639.96
NVIDIA          12                    88.50             +60.26%`;
  assert.deepEqual(many(text, both, { platform: 'moomoo' }).map((row) => [row.id, row.quantity, row.price, row.money]), [[30, 10, 273.6, 2736], [20, 12, 88.5, 1062]]);
  assert.deepEqual(many(text, both).map((row) => [row.symbol, row.id]), [['AAPL', undefined], ['NVDA', undefined]]);
});

test('Photo: days printed as headings, a trade date shared by all rows, and single trades stay single', () => {
  const us = [listing(40, 'fidelity', 'MSFT', 'Microsoft Corporation', 2), listing(41, 'fidelity', 'FXAIX', 'Fidelity 500 Index Fund', 50)];
  const headed = many(`14 Mar 2024
MSFT  Bought 2 @ $420.00
12 Apr 2024
FXAIX  Bought 5 @ $180.00`, us, { platform: 'fidelity' });
  assert.deepEqual(headed.map((row) => [row.symbol, row.date, row.quantity, row.money]), [['MSFT', '2024-03-14', 2, 840], ['FXAIX', '2024-04-12', 5, 900]]);
  const note = many(`Contract Note
Trade Date 16/12/2026
Commission 0.35%
Stock    Side    Quantity    Price      Amount
ABC      BUY     400         10,020     4,008,000
PWSA     SELL    100         6,720      672,000`, csx, { platform: 'csx' });
  assert.deepEqual(note.map((row) => [row.symbol, row.type, row.date, row.quantity, row.price, row.money, row.fee]), [['ABC', 'BUY', '2026-12-16', 400, 10020, 4008000, '0.35%'], ['PWSA', 'WITHDRAW', '2026-12-16', 100, 6720, 672000, '0.35%']]);
  assert.deepEqual(many('Order Details\nABC ACLEDA Bank Plc.\nBuy ABC\nQuantity 400\nPrice 10,020\nTotal 4,008,000 KHR\nBuy more ABC', csx), []);
});

test('Photo: words are put back in their columns, also when the photo is tilted', () => {
  const word = (text, x0, y0) => ({ text, x0, x1: x0 + text.length * 10, y0: y0 + x0 * 0.02, y1: y0 + 20 + x0 * 0.02 });
  const words = [word('Stock', 0, 40), word('Current', 200, 20), word('Security', 195, 40), word('Average', 400, 20), word('Price', 410, 40), word('ABC', 0, 90), word('400', 240, 90), word('9,500', 420, 90), word('PWSA', 0, 130), word('1,250', 220, 130), word('7,040', 420, 130)];
  assert.deepEqual(many(layout(words.reverse()), csx, { platform: 'csx' }).map((row) => [row.symbol, row.quantity, row.price]), [['ABC', 400, 9500], ['PWSA', 1250, 7040]]);
  const gaps = fillGaps([word('r', 0, 0), word('12', 300, 0)], [word('Filled', 0, 0), word('Qty', 80, 0), word('12', 302, 1)]);
  assert.deepEqual(gaps.map((item) => item.text), ['r', '12', 'Qty']);
});

test('Photo: two readings are compared; proof wins, a lost decimal point is restored, the rest is pointed out', () => {
  const proven = combine(read('Qty 35\nPrice 135.20\nTotal 473.20'), read('Qty 3.5\nPrice 135.20\nTotal 473.20'));
  assert.deepEqual([proven.quantity, proven.money, proven.doubts, proven.unsure], [3.5, 473.2, [], false]);
  const point = combine(read('Filled 35\nAvg. Price 135.20'), read('Filled 3.5\nAvg. Price 135.20'));
  assert.deepEqual([point.quantity, point.money, point.doubts], [3.5, 473.2, [{ field: 'quantity', values: [35, 3.5] }]]);
  const other = combine(read('Qty 80\nPrice 10'), read('Qty 60\nPrice 10'));
  assert.deepEqual([other.quantity, other.doubts.length], [80, 1]);
  const filled = combine(read('Qty 80'), read('Qty 80\nPrice 10\nTrade Date 14 Mar 2024'));
  assert.deepEqual([filled.money, filled.date, filled.doubts], [800, '2024-03-14', []]);
  assert.equal(read('Filled 04\nAvg. Price 2,950.00').quantity, 0.4);
  assert.equal(read('Qty 1\nPrice 73,21733').price, 73217.33);
  const rows = (text) => readTrades(text, csx, { today, platform: 'csx' });
  const once = combineTrades(rows('ABC\nQuantity 5\nPrice 100\nPWSA\nQuantity 6\nPrice 200'), []);
  assert.deepEqual(once.map((row) => row.read.once), [true, true]);
});

const tokyo = [listing(60, 'moomoo', '7203.T', 'Toyota Motor Corporation', 30), listing(61, 'moomoo', '6758.T', 'Sony Group Corporation', 31), listing(62, 'moomoo', '130A.T', 'Veritas In Silico Inc.', 900000), listing(63, 'moomoo', 'AAPL', 'Apple Inc.', 1)];

test('Photo: Tokyo shares by code or name, with amounts in yen', () => {
  const single = read('moomoo\n7203 Toyota Motor\nBuy Filled\nFilled Qty 100\nAvg Price \u00a53,540\nFilled Amount \u00a5354,000\nCommission \u00a50\nFilled Time 2026/11/04 10:15:30 JST');
  assert.deepEqual([single.symbols[0].symbol, single.quantity, single.price, single.money, single.currency, single.date, single.time], ['7203.T', 100, 3540, 354000, 'JPY', '2026-11-04', '10:15:30']);
  const rows = many(`Name                 Qty      Avg Cost      P/L
7203.T Toyota        100      2,850         +69,000
6758.T Sony          200      3,900         -12,000
130A.T Veritas       500      310           -11,000`, tokyo, { platform: 'moomoo' });
  assert.deepEqual(rows.map((row) => [row.id, row.quantity, row.price]), [[60, 100, 2850], [61, 200, 3900], [62, 500, 310]]);
  const bare = many('Positions JPY\n7203 Toyota Motor\nQty 100\nAvg Cost 2,850\n6758 Sony Group\nQty 200\nAvg Cost 3,900', tokyo, { platform: 'moomoo' });
  assert.deepEqual(bare.map((row) => [row.id, row.quantity, row.money]), [[60, 100, 285000], [61, 200, 780000]]);
});

test('Photo: US shares paid in yen keep the yen amount and do not count as misread', () => {
  const result = read('moomoo\nAAPL Apple\nBuy\nFilled Qty 10\nAvg Price US$172.50\nTotal Paid \u00a5258,000');
  assert.deepEqual([result.quantity, result.money, result.currency, result.unsure], [10, 258000, 'JPY', false]);
});

test('A fund price per 10,000 units does not inflate the money or the units calculated from it', () => {
  const fund = { priceUnits: 10_000 };
  const read = { quantity: 46_937, price: 21_305, money: 46_937 * 21_305, calculated: 'money', unsure: false };
  assert.equal(inUnits(read, fund).money, 99_999);
  assert.equal(inUnits(read, { priceUnits: 1 }), read);
  assert.equal(inUnits({ quantity: 100_000 / 21_305, price: 21_305, money: 100_000, calculated: 'quantity' }, fund).quantity, 46_937);
  assert.equal(inUnits({ quantity: 46_937, price: 21_305, money: 100_000, calculated: null, unsure: true }, fund).unsure, false);
});
