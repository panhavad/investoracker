import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowLeft, ArrowUpRight, Banknote, CalendarDays, ChevronRight, CircleAlert, Coins, ImageUp, NotebookPen, Percent, Plus, ScanText, Search, SearchX, Tag, ZoomIn } from 'lucide-react';
import { createProgress, nested } from '../../../shared/progress.js';
import { api, post, put } from '../api.js';
import { loadPart } from '../parts.js';
import { chooseInstrument } from '../photo-text.js';
import { useApp } from '../state.jsx';
import { day, exactTime, localDate, localTime, price, quantity, readTime } from '../format.js';
import { Loader, Loading } from './Loader.jsx';
import { Button, Empty, Field, FormError, LoadError, Modal, PLATFORM, Segments, Tile, TimeField, useAction } from './ui.jsx';

// Asks for the next items once it scrolls into view.
function LoadMore({ onVisible }) {
  const ref = useRef(null);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && onVisible(), { rootMargin: '120px' });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return <div ref={ref} className="load-more" />;
}

const EMPTY_LIST = { items: [], more: false, loading: true, error: null, progress: { percent: 0, label: '' } };

function Picker({ type, holdings, platform: initial, query: firstQuery = '', onPick }) {
  const [platform, setPlatform] = useState(initial || 'csx');
  const [query, setQuery] = useState(firstQuery);
  const [list, setList] = useState(EMPTY_LIST);
  const turn = useRef(0);
  const owned = type === 'WITHDRAW';

  async function load(offset = 0) {
    const current = ++turn.current;
    const label = query.trim() ? `Searching ${PLATFORM[platform].name} for "${query.trim()}"` : `Loading ${offset ? 'more of ' : ''}the ${PLATFORM[platform].name} list`;
    const report = (fraction) => {
      if (current === turn.current) setList((previous) => ({ ...previous, progress: { percent: Math.floor(fraction * 100), label } }));
    };
    setList((previous) => ({ ...previous, loading: true, error: null, progress: { percent: 0, label } }));
    try {
      const data = await api(`/instruments?${new URLSearchParams({ platform, q: query.trim(), offset })}`, { report });
      if (current === turn.current) setList((previous) => ({ ...previous, items: offset ? [...previous.items, ...data.items] : data.items, more: data.more, loading: false, error: null }));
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
          <button key={id} type="button" aria-pressed={platform === id} onClick={() => { if (id !== platform) { setPlatform(id); setList(EMPTY_LIST); } }}>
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
            {!owned && (list.loading ? <Loader {...list.progress} /> : list.more && <LoadMore key={list.items.length} onVisible={() => load(list.items.length)} />)}
          </>
        ) : !owned && list.loading ? (
          <Loading of={[{ progress: { ...list.progress, label: list.progress.label || `Loading the ${PLATFORM[platform].name} list` } }]} skeleton="rows" />
        ) : (
          <Empty icon={SearchX} title={owned ? 'Nothing held here' : 'No match'} text={owned ? `You have no ${PLATFORM[platform].name} holdings to withdraw from.` : 'Check the spelling, or try the ticker symbol.'} />
        )}
      </div>
    </div>
  );
}

const tidy = (value, digits) => (Number.isFinite(value) ? String(Number(value.toFixed(digits))) : '');
const toNumber = (value) => Number(String(value).replace(/,/g, ''));

function Details({ type, instrument, trade, photo, onSaved, onBack }) {
  const read = photo?.read;
  const { toast, changed } = useApp();
  const { busy, error, progress, run } = useAction();
  const [date, setDate] = useState(read?.date || trade?.date || localDate());
  const [time, setTime] = useState(read?.time || readTime(trade?.time || '') || localTime());
  const [amount, setAmount] = useState(read?.money ? tidy(read.money, 8) : trade && !read?.quantity ? String(trade.money) : '');
  const [count, setCount] = useState(read?.quantity ? tidy(read.quantity, 8) : trade && !read?.money ? String(trade.quantity) : '');
  // Which of the two fields is calculated from the market price; null means the user typed both.
  const [auto, setAuto] = useState(read?.money && !read.quantity ? 'count' : read?.quantity && !read.money ? 'amount' : null);
  const [fee, setFee] = useState(read?.fee ? tidy(read.fee, 8) : trade?.fee ? String(trade.fee) : '');
  const [note, setNote] = useState(trade?.note || '');
  const [quote, setQuote] = useState({ loading: true, progress: { percent: 0, label: `Looking up the ${instrument.symbol} price` } });
  const buying = type === 'BUY';
  const currency = instrument.currency;
  const digits = ['KHR', 'JPY'].includes(currency) ? 0 : 2;

  const when = new Date(`${date}T${time}`);
  const at = Number.isNaN(when.getTime()) ? null : when.toISOString();
  const instrumentId = trade?.instrumentId ?? instrument.id;

  useEffect(() => {
    if (!at) return undefined;
    let current = true;
    const report = (fraction, label) => {
      if (current) setQuote((previous) => ({ ...previous, progress: { percent: Math.floor(fraction * 100), label: label || previous.progress.label } }));
    };
    setQuote((previous) => ({ ...previous, loading: true, progress: { percent: 0, label: `Looking up the ${instrument.symbol} price` } }));
    const timer = setTimeout(async () => {
      try {
        const data = await api(`/instruments/${instrumentId}/quote?${new URLSearchParams({ date, time, at, ...(trade ? { except: trade.id } : {}) })}`, { report });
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
    run(async (report) => {
      if (!at) throw new Error('Enter a valid date and time');
      const useAuto = quote.price ? auto : null;
      const read = (value, label) => {
        if (value === '') return undefined;
        const number = toNumber(value);
        if (!Number.isFinite(number)) throw new Error(`${label} must be a number`);
        return number;
      };
      const body = {
        instrumentId, type, date, time, at, note, background: true,
        money: useAuto === 'amount' ? undefined : read(amount, 'Money'),
        quantity: useAuto === 'count' ? undefined : read(count, 'Quantity'),
        fee: read(fee, 'Fee'),
      };
      if (trade) await put(`/transactions/${trade.id}`, body, report);
      else await post('/transactions', body, report);
      toast(trade ? 'Transaction updated' : buying ? `${instrument.symbol} purchase saved` : `${instrument.symbol} withdrawal saved`);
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
          <TimeField value={time} onChange={setTime} />
        </div>
        <div className="quote" aria-live="polite">
          <Tag size={17} />
          {quote.loading ? <Loader {...quote.progress} />
            : quote.price ? <span>{buying || !quote.held ? '' : `Held then: ${quantity(quote.held)}. `}Price then: <b>{price(quote.price, currency)}</b> <small>({quote.asOf?.length > 10 ? exactTime(quote.asOf) : day(quote.asOf)})</small></span>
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
        {busy && <Loader percent={progress.percent} label={progress.label || 'Saving'} />}
        <FormError error={error} />
      </div>
      <footer>
        {onBack && <Button icon={ArrowLeft} onClick={onBack}>Back</Button>}
        <Button type="submit" kind="primary" busy={busy} progress={progress} icon={buying ? Plus : ArrowDownToLine}>{trade ? 'Save changes' : buying ? 'Save purchase' : 'Save withdrawal'}</Button>
      </footer>
    </form>
  );
}

const FIELDS = ['date', 'time', 'quantity', 'money'];

function PhotoSummary({ photo, instrument }) {
  const [large, setLarge] = useState(false);
  const { read } = photo;
  const filled = [...FIELDS, 'fee'].filter((key) => read[key] !== null);
  const missing = FIELDS.filter((key) => read[key] === null);
  const other = instrument && photo.guess && photo.guess !== instrument.symbol ? photo.guess : null;
  const warnings = [
    read.several && 'The photo seems to show more than one trade. Only one is filled in, so crop the photo to a single trade if this is the wrong one.',
    read.unsure && 'Quantity times price does not match the money in the photo. Correct whichever was misread.',
    read.dateUnsure && read.date && `The date can be read two ways. It is filled in as ${day(read.date)}.`,
    other && `The photo looks like ${other}, but this entry is for ${instrument.symbol}.`,
    instrument && read.currency && read.currency !== instrument.currency && `The photo shows ${read.currency}, but ${instrument.symbol} is recorded in ${instrument.currency}.`,
    read.feeUnit && `The fee was paid in ${read.feeUnit}, so it is not filled in.`,
    read.zone && `The time is filled in exactly as printed, in ${read.zone} time.`,
  ].filter(Boolean);
  return (
    <div className="photo-summary">
      <button type="button" className="photo-thumb" aria-expanded={large} aria-label={large ? 'Make the photo smaller' : 'Show the photo larger'} onClick={() => setLarge(!large)}><img src={photo.preview} alt="" /><ZoomIn size={15} /></button>
      <div>
        {filled.length ? <b>Read from your photo: {filled.join(', ')}</b> : <b>No trade details could be read from this photo</b>}
        <p>{filled.length ? 'Compare them with the photo before you save.' : 'Try a sharper photo or a screenshot, or type the values yourself.'}{filled.length > 0 && missing.length > 0 && ` Not found: ${missing.join(', ')}.`}</p>
        {warnings.map((line) => <p key={line} className="photo-warning"><CircleAlert size={15} />{line}</p>)}
      </div>
      {large && <img className="photo-large" src={photo.preview} alt="The photo you added" />}
    </div>
  );
}

function PhotoButton({ onFile, compact }) {
  const input = useRef(null);
  useEffect(() => {
    const paste = (event) => {
      const file = [...(event.clipboardData?.files || [])].find((item) => item.type.startsWith('image/'));
      if (!file) return;
      event.preventDefault();
      onFile(file);
    };
    window.addEventListener('paste', paste);
    return () => window.removeEventListener('paste', paste);
  }, [onFile]);
  return (
    <button
      type="button" className={compact ? 'link' : 'photo-drop'} onClick={() => input.current.click()} onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => { event.preventDefault(); if (event.dataTransfer.files[0]) onFile(event.dataTransfer.files[0]); }}
    >
      {compact ? 'Use another photo' : <><ImageUp size={20} /><span><b>Fill in from a photo</b><small>Choose, drop or paste a photo of the trade. It is read on this device and never uploaded.</small></span></>}
      <input ref={input} type="file" accept="image/*" hidden onClick={(event) => event.stopPropagation()} onChange={(event) => { const [file] = event.target.files; event.target.value = ''; if (file) onFile(file); }} />
    </button>
  );
}

export function TradeModal({ type: firstType, instrument: preset, trade, platform, holdings = [], onClose }) {
  const fixed = preset || trade || null;
  const [type, setType] = useState(firstType);
  const [instrument, setInstrument] = useState(fixed);
  const [photo, setPhoto] = useState(null);
  const reading = useAction();
  const buying = type === 'BUY';
  const title = trade ? `Edit ${buying ? 'purchase' : 'withdrawal'}` : buying ? 'Record a purchase' : 'Record a withdrawal';

  const usePhoto = useRef(null);
  usePhoto.current = (file) => {
    if (reading.busy) return;
    reading.run(async (report) => {
      const [loaded, read, matched] = createProgress([{ label: 'Loading the photo reader' }, { label: 'Reading the photo', weight: 12 }, { label: 'Finding the investment' }], nested(report));
      const { readPhoto } = await loadPart('photo', loaded);
      loaded(1);
      const result = await readPhoto(file, nested(read));
      read(1);
      const symbols = result.read.symbols.slice(0, 40).map((item) => item.symbol);
      const matches = symbols.length || result.read.words.length ? await api('/instruments/match', { method: 'POST', body: { symbols, words: result.read.words }, report: matched }) : [];
      const choice = chooseInstrument(result.read, matches, { platform: fixed?.platform || platform || instrument?.platform, held: holdings.map((row) => row.instrumentId) });
      const guess = choice.instrument?.symbol || (result.read.symbols[0]?.score >= 6 ? result.read.symbols[0].symbol : null);
      setPhoto({ ...result, guess, key: Date.now(), platform: choice.platform, query: choice.query });
      if (!trade && result.read.type) setType(result.read.type);
      if (!fixed) setInstrument(choice.instrument || null);
    });
  };
  const onFile = useCallback((file) => usePhoto.current(file), []);

  const subtitle = reading.busy ? 'This takes a few seconds' : instrument ? (buying ? 'When you bought, and how much you put in' : 'When you took money out, and how much') : 'Choose the platform, then the investment';
  return (
    <Modal wide title={title} subtitle={subtitle} onClose={onClose}>
      <div className="photo-area">
        {reading.busy ? <div className="photo-reading"><ScanText size={20} /><Loader percent={reading.progress.percent} label={reading.progress.label || 'Loading the photo reader'} /></div>
          : photo ? <PhotoSummary photo={photo} instrument={instrument} /> : <PhotoButton onFile={onFile} />}
        <FormError error={reading.error} />
        {photo && !reading.busy && (
          <div className="photo-actions">
            {!trade && <Segments label="Kind of entry" options={[{ value: 'BUY', label: 'Purchase', icon: ArrowUpRight }, { value: 'WITHDRAW', label: 'Withdrawal', icon: ArrowDownToLine }]} value={type} onChange={setType} />}
            <PhotoButton compact onFile={onFile} />
          </div>
        )}
      </div>
      {!reading.busy && (instrument
        ? <Details key={photo?.key || 'typed'} type={type} instrument={instrument} trade={trade} photo={photo} onSaved={onClose} onBack={fixed ? null : () => setInstrument(null)} />
        : <Picker key={`${photo?.key}${type}`} type={type} holdings={holdings} platform={photo?.platform || platform} query={photo?.query} onPick={(item) => { reading.clear(); setInstrument(item); }} />)}
    </Modal>
  );
}