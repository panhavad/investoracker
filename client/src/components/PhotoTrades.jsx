import { useState } from 'react';
import { ArrowDownToLine, ArrowUpRight, Banknote, CalendarDays, CircleAlert, CircleHelp, Coins, Plus, ZoomIn } from 'lucide-react';
import { api, post } from '../api.js';
import { useApp } from '../state.jsx';
import { day, localDate, readTime } from '../format.js';
import { inUnits } from '../photo-text.js';
import { Loader } from './Loader.jsx';
import { FeeField, feeBody, payableInYen, readNumber, tidy, UnitSwitch } from './TradeFields.jsx';
import { Button, Field, FormError, PLATFORM, platformName, Segments, Tile, TimeField, useAction } from './ui.jsx';

const NO_TIME = '09:00:00';
let nextKey = 1;

// The photo is read twice; whatever came out differently is pointed out instead of being decided silently.
export const doubtLines = (read) => [
  ...(read.doubts || []).filter(({ field }) => field !== 'price').map(({ field, values }) => `The ${field} was read as ${values.join(' and as ')}. Check it in the photo.`),
  ...(read.doubts || []).filter(({ field }) => field === 'price' && read.calculated).map(({ values }) => `The price was read as ${values.join(' and as ')}, and the ${read.calculated} is calculated from it. Check it in the photo.`),
  read.once && 'This one was only recognized in one of two readings. Check it carefully.',
].filter(Boolean);

// Turns what was read into an editable entry. `saved` are the user's transactions, to notice entries recorded before.
export function rowFrom({ read: printed, instrument, candidates, symbol }, { photo, type, saved }) {
  const read = inUnits(printed, instrument);
  const row = {
    printed,
    key: nextKey++, paidIn: read.currency === 'JPY' ? 'JPY' : null, photo, symbol, instrument, candidates, include: true, error: null,
    type: read.type || type, date: read.date || '', time: read.time || NO_TIME,
    amount: read.money ? tidy(read.money, 8) : '', count: read.quantity ? tidy(read.quantity, 8) : '',
    fee: read.feePercent !== null ? tidy(read.feePercent, 8) : read.fee ? tidy(read.fee, 8) : '', feeUnit: read.feePercent !== null ? '%' : 'money',
    notes: [
      !read.time && read.date && `No time in the photo, so ${NO_TIME} is filled in.`,
      ...doubtLines(read),
      read.unsure && 'Quantity times price does not match the money. Correct whichever was misread.',
      read.dateUnsure && read.date && `The date can be read two ways. It is filled in as ${day(read.date)}.`,
      read.feeConverted && `The fee was paid in ${read.feeConverted} and is converted at the trade price.`,
      read.feeUnit && `The fee was paid in ${read.feeUnit}, so it is not filled in.`,
      read.zone && `The time is as printed, in ${read.zone} time.`,
    ].filter(Boolean),
  };
  const same = instrument && saved.some((item) => item.instrumentId === instrument.id && item.type === row.type && item.date === read.date && (!read.time || readTime(item.time) === read.time) && Math.abs(item.quantity - read.quantity) <= Math.abs(read.quantity) * 1e-6);
  if (same) Object.assign(row, { include: false, notes: ['You have already recorded this one, so it is not selected.', ...row.notes] });
  return row;
}

// Another investment for an entry. Amounts the user has not touched follow the way its price is quoted.
export function chooseFor(row, instrument) {
  const [before, after] = [inUnits(row.printed, row.instrument), inUnits(row.printed, instrument)];
  const follow = (value, key) => (value === tidy(before[key] || NaN, 8) ? tidy(after[key] || NaN, 8) : value);
  return { ...row, instrument, symbol: instrument.symbol, error: null, amount: follow(row.amount, 'money'), count: follow(row.count, 'quantity') };
}

const problemIn = (row) =>
  !row.instrument ? 'Choose which investment this is.' : !row.date ? 'Enter the date, it is not in the photo.' : !readTime(row.time) ? 'Enter the time like 14:30:05.' : !row.amount && !row.count ? 'Enter the money or the quantity.' : null;

export function PhotoTrades({ rows, setRows, photos, onPick, onClose }) {
  const { toast, changed } = useApp();
  const { busy, progress, error, run } = useAction();
  const [large, setLarge] = useState(null);
  const [date, setDate] = useState('');
  const update = (key, values) => setRows((list) => list.map((row) => (row.key === key ? { ...row, error: null, ...values } : row)));
  const chosen = rows.filter((row) => row.include);
  const undated = rows.filter((row) => row.include && !row.date);
  const open = rows.filter((row) => !row.instrument && new Set(row.candidates.map((item) => item.platform)).size > 1);
  const platforms = [...new Set(open.flatMap((row) => row.candidates.map((item) => item.platform)))];

  const save = () => run(async (report) => {
    const problems = new Map(chosen.map((row) => [row.key, problemIn(row)]).filter(([, problem]) => problem));
    if (problems.size) {
      setRows((list) => list.map((row) => ({ ...row, error: problems.get(row.key) || null })));
      throw new Error(`${problems.size} ${problems.size === 1 ? 'entry' : 'entries'} still ${problems.size === 1 ? 'needs' : 'need'} something. Nothing was saved yet.`);
    }
    // Oldest first, so a sale finds the purchase it belongs to.
    const order = [...chosen].sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`) || (a.type === 'BUY' ? -1 : 1));
    const failed = new Map();
    for (const [index, row] of order.entries()) {
      const label = `Saving ${row.instrument.symbol}, ${index + 1} of ${order.length}`;
      report(index / order.length, label);
      try {
        const time = readTime(row.time);
        await post('/transactions', {
          instrumentId: row.instrument.id, type: row.type, date: row.date, time, at: new Date(`${row.date}T${time}`).toISOString(), background: true,
          ...(row.paidIn && payableInYen(row.instrument) ? { paidIn: row.paidIn } : {}), money: readNumber(row.amount, 'Money'), quantity: readNumber(row.count, 'Quantity'), ...feeBody(row.fee, row.feeUnit),
        }, (fraction) => report((index + fraction) / order.length, label));
      } catch (problem) {
        failed.set(row.key, problem.message);
      }
    }
    const done = order.length - failed.size;
    if (done) {
      toast(`${done} ${done === 1 ? 'entry' : 'entries'} saved`);
      changed();
    }
    if (!failed.size) return onClose();
    setRows((list) => list.filter((row) => !row.include || failed.has(row.key)).map((row) => ({ ...row, error: failed.get(row.key) || null })));
    throw new Error(`${failed.size} ${failed.size === 1 ? 'entry was' : 'entries were'} not saved. See the reason next to each one.`);
  });

  return (
    <>
      <div className="modal-body">
        <div className="photo-strip">
          {photos.map((photo, index) => <button key={photo} type="button" className="photo-thumb" aria-expanded={large === index} aria-label={`Show photo ${index + 1} larger`} onClick={() => setLarge(large === index ? null : index)}><img src={photo} alt="" /><ZoomIn size={15} /></button>)}
          <div>
            <b>{rows.length} trades found</b>
            <p>Compare them with the photo, correct what is wrong and clear the ones you do not want.</p>
          </div>
        </div>
        {large !== null && <img className="photo-large" src={photos[large]} alt={`Photo ${large + 1}`} />}
        {platforms.length > 1 && (
          <div className="notice">
            <CircleHelp size={18} /><p>The photo does not say which platform it is from.</p>
            <Segments label="Platform" value={null} options={platforms.map((id) => ({ value: id, label: PLATFORM[id].short, icon: PLATFORM[id].icon }))}
              onChange={(id) => setRows((list) => list.map((row) => (row.instrument ? row : { ...row, instrument: row.candidates.find((item) => item.platform === id) || null, error: null })))} />
          </div>
        )}
        {undated.length > 1 && (
          <div className="notice">
            <CalendarDays size={18} /><p>{undated.length} entries have no date in the photo. A list of holdings never shows when you bought.</p>
            <Field label="Same date for all of them" icon={CalendarDays} type="date" min="1990-01-01" max={localDate()} value={date} onChange={(event) => setDate(event.target.value)} />
            <Button disabled={!date} onClick={() => setRows((list) => list.map((row) => (row.include && !row.date ? { ...row, date, error: null } : row)))}>Use this date</Button>
          </div>
        )}
        <ul className="trade-rows">
          {rows.map((row) => {
            const { instrument } = row;
            const name = instrument?.symbol || row.symbol || 'Entry';
            const payable = payableInYen(instrument);
            const currency = (payable && row.paidIn) || instrument?.currency || 'USD';
            return (
              <li key={row.key} className={`${row.include ? '' : 'off'} ${row.error ? 'wrong' : ''}`}>
                <header>
                  <input type="checkbox" checked={row.include} aria-label={`Save ${name}`} onChange={(event) => update(row.key, { include: event.target.checked })} />
                  {instrument ? <Tile icon={PLATFORM[instrument.platform].icon} tint={PLATFORM[instrument.platform].tint} size={17} /> : <Tile icon={CircleHelp} tint="amber" size={17} />}
                  <div><b>{name}</b><small>{instrument ? `${instrument.name}, ${platformName(instrument)}` : 'Not chosen yet'}</small></div>
                  <button type="button" className="link" onClick={() => onPick(row.key)}>{instrument ? 'Change' : 'Choose'}</button>
                  <Segments label={`Kind of entry for ${name}`} value={row.type} onChange={(type) => update(row.key, { type })} options={[{ value: 'BUY', label: 'Purchase', icon: ArrowUpRight }, { value: 'WITHDRAW', label: 'Withdrawal', icon: ArrowDownToLine }]} />
                </header>
                {row.include && (
                  <div className="trade-fields">
                    <Field label="Date" icon={CalendarDays} type="date" min="1990-01-01" max={localDate()} value={row.date} onChange={(event) => update(row.key, { date: event.target.value })} />
                    <TimeField value={row.time} onChange={(time) => update(row.key, { time })} hint={null} />
                    <Field label={payable ? 'Money' : `Money, ${currency}`} icon={Banknote} action={payable && <UnitSwitch label="Money in" options={[instrument.currency, 'JPY']} value={currency} onChange={(unit) => update(row.key, { paidIn: unit === 'JPY' ? 'JPY' : null })} />} inputMode="decimal" value={row.amount} placeholder="From price" onChange={(event) => update(row.key, { amount: event.target.value })} />
                    <Field label="Quantity" icon={Coins} inputMode="decimal" value={row.count} placeholder="From price" onChange={(event) => update(row.key, { count: event.target.value })} />
                    <FeeField label="Fee" value={row.fee} unit={row.feeUnit} currency={currency} amount={row.amount} onValue={(fee) => update(row.key, { fee })} onUnit={(feeUnit) => update(row.key, { feeUnit })} />
                  </div>
                )}
                {row.error && <p className="note bad" role="alert">{row.error}</p>}
                {row.notes.map((line) => <p key={line} className="photo-warning"><CircleAlert size={15} />{line}</p>)}
              </li>
            );
          })}
        </ul>
        {busy && <Loader percent={progress.percent} label={progress.label || 'Saving'} />}
        <FormError error={error} />
      </div>
      <footer><Button kind="primary" icon={Plus} busy={busy} progress={progress} disabled={!chosen.length} onClick={save}>Save {chosen.length} {chosen.length === 1 ? 'entry' : 'entries'}</Button></footer>
    </>
  );
}

export const savedTransactions = () => api('/transactions').catch(() => []);
