import { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowLeft, Banknote, CalendarDays, ChevronRight, Clock, Coins, NotebookPen, Percent, Plus, Search, SearchX, Tag } from 'lucide-react';
import { api, post, put } from '../api.js';
import { useApp } from '../state.jsx';
import { day, dayTime, localDate, localTime, price, quantity } from '../format.js';
import { Button, Empty, Field, FormError, LoadError, Modal, PLATFORM, Tile, useAction } from './ui.jsx';

function Picker({ type, holdings, platform: initial, onPick }) {
  const [platform, setPlatform] = useState(initial || 'csx');
  const [query, setQuery] = useState('');
  const [list, setList] = useState({ items: [], more: false, loading: true, error: null });
  const turn = useRef(0);
  const owned = type === 'WITHDRAW';

  async function load(offset = 0) {
    const current = ++turn.current;
    setList((previous) => ({ ...previous, loading: true, error: null }));
    try {
      const data = await api(`/instruments?${new URLSearchParams({ platform, q: query.trim(), offset })}`);
      if (current === turn.current) setList((previous) => ({ items: offset ? [...previous.items, ...data.items] : data.items, more: data.more, loading: false, error: null }));
    } catch (error) {
      if (current === turn.current) setList((previous) => ({ ...previous, loading: false, error }));
    }
  }
  useEffect(() => {
    if (owned) return undefined;
    const timer = setTimeout(() => load(), query ? 300 : 0);
    return () => clearTimeout(timer);
  }, [platform, query, owned]);

  const match = query.trim().toLowerCase();
  const items = owned
    ? holdings.filter((row) => row.platform === platform && row.quantity > 0 && `${row.symbol} ${row.name}`.toLowerCase().includes(match)).map((row) => ({ ...row, id: row.instrumentId }))
    : list.items;

  return (
    <div className="modal-body picker">
      <div className="platform-picker" role="group" aria-label="Platform">
        {Object.entries(PLATFORM).map(([id, item]) => (
          <button key={id} type="button" aria-pressed={platform === id} onClick={() => { setPlatform(id); setList({ items: [], more: false, loading: true, error: null }); }}>
            <Tile icon={item.icon} tint={item.tint} size={17} />{item.name}
          </button>
        ))}
      </div>
      <Field label={owned ? 'Find a holding' : 'Find a stock, fund or coin'} icon={Search} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name or symbol" autoComplete="off" autoFocus />
      <div className="pick-list" aria-busy={!owned && list.loading}>
        {!owned && list.error ? (
          <LoadError error={list.error} retry={() => load()} />
        ) : items.length ? (
          <>
            {items.map((item) => (
              <button key={item.id} type="button" onClick={() => onPick(item)}>
                <b>{item.symbol}</b>
                <span>{item.name}</span>
                <small>{owned ? `${quantity(item.quantity)} held` : [item.type, item.exchange].filter((part, index, all) => part && all.indexOf(part) === index).join(' / ')}</small>
                <ChevronRight size={16} />
              </button>
            ))}
            {!owned && list.more && <Button busy={list.loading} onClick={() => load(list.items.length)}>Show more</Button>}
          </>
        ) : !owned && list.loading ? (
          <p className="quiet">Loading the list</p>
        ) : (
          <Empty icon={SearchX} title={owned ? 'Nothing held here' : 'No match'} text={owned ? `You have no ${PLATFORM[platform].name} holdings to withdraw from.` : 'Check the spelling, or try the ticker symbol.'} />
        )}
      </div>
    </div>
  );
}

const tidy = (value, digits) => (Number.isFinite(value) ? String(Number(value.toFixed(digits))) : '');
const toNumber = (value) => Number(String(value).replace(/,/g, ''));

function Details({ type, instrument, trade, onSaved, onBack }) {
  const { toast, changed } = useApp();
  const { busy, error, run } = useAction();
  const [date, setDate] = useState(trade?.date || localDate());
  const [time, setTime] = useState(trade?.time || localTime());
  const [amount, setAmount] = useState(trade ? String(trade.money) : '');
  const [count, setCount] = useState(trade ? String(trade.quantity) : '');
  // Which of the two fields is calculated from the market price; null means the user typed both.
  const [auto, setAuto] = useState(null);
  const [fee, setFee] = useState(trade?.fee ? String(trade.fee) : '');
  const [note, setNote] = useState(trade?.note || '');
  const [quote, setQuote] = useState({ loading: true });
  const buying = type === 'BUY';
  const currency = instrument.currency;
  const digits = ['KHR', 'JPY'].includes(currency) ? 0 : 2;

  const when = new Date(`${date}T${time}`);
  const at = Number.isNaN(when.getTime()) ? null : when.toISOString();
  const instrumentId = trade?.instrumentId ?? instrument.id;

  useEffect(() => {
    if (!at) return undefined;
    let current = true;
    setQuote((previous) => ({ ...previous, loading: true }));
    const timer = setTimeout(async () => {
      try {
        const data = await api(`/instruments/${instrumentId}/quote?${new URLSearchParams({ date, time, at, ...(trade ? { except: trade.id } : {}) })}`);
        if (current) setQuote({ ...data, loading: false });
      } catch (problem) {
        if (current) setQuote({ price: null, held: 0, loading: false, error: problem.message });
      }
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [date, time, at, instrumentId]);

  useEffect(() => {
    if (!quote.price) {
      if (auto === 'count') setCount('');
      if (auto === 'amount') setAmount('');
      return;
    }
    if (auto === 'count') setCount(toNumber(amount) > 0 ? tidy(toNumber(amount) / quote.price, 8) : '');
    if (auto === 'amount') setAmount(toNumber(count) > 0 ? tidy(toNumber(count) * quote.price, digits) : '');
  }, [quote.price, auto, amount, count, digits]);

  function editAmount(value) {
    setAmount(value);
    if (auto === 'amount') setAuto(null);
    else if (!count || auto === 'count') setAuto('count');
  }
  function editCount(value) {
    setCount(value);
    if (auto === 'count') setAuto(null);
    else if (!amount || auto === 'amount') setAuto('amount');
  }

  const implied = toNumber(amount) > 0 && toNumber(count) > 0 ? toNumber(amount) / toNumber(count) : null;
  const far = implied && quote.price && !auto && Math.abs(implied / quote.price - 1) > 0.2;

  function submit(event) {
    event.preventDefault();
    run(async () => {
      if (!at) throw new Error('Enter a valid date and time');
      const useAuto = quote.price ? auto : null;
      const read = (value, label) => {
        if (value === '') return undefined;
        const number = toNumber(value);
        if (!Number.isFinite(number)) throw new Error(`${label} must be a number`);
        return number;
      };
      const body = {
        instrumentId, type, date, time, at, note,
        money: useAuto === 'amount' ? undefined : read(amount, 'Money'),
        quantity: useAuto === 'count' ? undefined : read(count, 'Quantity'),
        fee: read(fee, 'Fee'),
      };
      if (trade) await put(`/transactions/${trade.id}`, body);
      else await post('/transactions', body);
      toast(trade ? 'Transaction updated' : buying ? `${instrument.symbol} purchase recorded` : `${instrument.symbol} withdrawal recorded`);
      changed();
      onSaved();
    });
  }

  return (
    <form onSubmit={submit}>
      <div className="modal-body">
        <div className="picked">
          <Tile icon={PLATFORM[instrument.platform].icon} tint={PLATFORM[instrument.platform].tint} />
          <div><b>{instrument.symbol}</b><span>{instrument.name}</span></div>
          <small>{PLATFORM[instrument.platform].name}, {currency}</small>
        </div>
        <div className="two">
          <Field label={buying ? 'Date bought' : 'Date withdrawn'} icon={CalendarDays} type="date" min="1990-01-01" max={localDate()} value={date} onChange={(event) => setDate(event.target.value)} required />
          <Field label="Time" icon={Clock} type="time" value={time} onChange={(event) => setTime(event.target.value)} required />
        </div>
        <div className={`quote ${quote.loading ? 'waiting' : ''}`} aria-live="polite">
          <Tag size={17} />
          {quote.loading && quote.price === undefined ? <span>Looking up the price</span>
            : quote.price ? <span>{buying || !quote.held ? '' : `Held then: ${quantity(quote.held)}. `}Price then: <b>{price(quote.price, currency)}</b> <small>({quote.asOf?.length > 10 ? dayTime(quote.asOf) : day(quote.asOf)})</small></span>
            : <span>{quote.error || `No stored price for ${instrument.symbol} on this date. Enter both the money and the quantity.`}</span>}
        </div>
        <div className="two">
          <Field label={buying ? 'Money put in' : 'Money withdrawn'} icon={Banknote} inputMode="decimal" value={amount} onChange={(event) => editAmount(event.target.value)} placeholder={`0 ${currency}`} hint={auto === 'amount' && amount ? 'Calculated from the price. You can change it.' : `In ${currency}`} autoFocus />
          <Field
            label="Quantity" icon={Coins} inputMode="decimal" value={count} onChange={(event) => editCount(event.target.value)} placeholder="0"
            hint={auto === 'count' && count ? 'Calculated from the price. You can change it.' : 'Shares, units or coins'}
            action={!buying && quote.held > 0 && <button type="button" className="link" onClick={() => { setCount(String(quote.held)); setAuto('amount'); }}>Withdraw all</button>}
          />
        </div>
        {far && <p className="note warn">That works out to {price(implied, currency)} each, against a market price of {price(quote.price, currency)}. Check the numbers before saving.</p>}
        <div className="two">
          <Field label="Fee (optional)" icon={Percent} inputMode="decimal" value={fee} onChange={(event) => setFee(event.target.value)} placeholder="0" hint={buying ? 'Added to the money put in' : 'Taken off the money withdrawn'} />
          <Field label="Note (optional)" icon={NotebookPen} value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} placeholder="Anything to remember" />
        </div>
        <FormError error={error} />
      </div>
      <footer>
        {onBack && <Button icon={ArrowLeft} onClick={onBack}>Back</Button>}
        <Button type="submit" kind="primary" busy={busy} icon={buying ? Plus : ArrowDownToLine}>{trade ? 'Save changes' : buying ? 'Save purchase' : 'Save withdrawal'}</Button>
      </footer>
    </form>
  );
}

export function TradeModal({ type, instrument: preset, trade, platform, holdings = [], onClose }) {
  const [instrument, setInstrument] = useState(preset || trade || null);
  const buying = type === 'BUY';
  const title = trade ? `Edit ${buying ? 'purchase' : 'withdrawal'}` : buying ? 'Record a purchase' : 'Record a withdrawal';
  return (
    <Modal wide title={title} subtitle={instrument ? (buying ? 'When you bought, and how much you put in' : 'When you took money out, and how much') : 'Choose the platform, then the investment'} onClose={onClose}>
      {instrument
        ? <Details type={type} instrument={instrument} trade={trade} onSaved={onClose} onBack={preset || trade ? null : () => setInstrument(null)} />
        : <Picker type={type} holdings={holdings} platform={platform} onPick={setInstrument} />}
    </Modal>
  );
}
