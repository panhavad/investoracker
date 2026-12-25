import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowLeft, ArrowUpRight, Banknote, CalendarDays, ChevronRight, CircleAlert, Coins, ImageUp, NotebookPen, Plus, ScanText, Search, SearchX, Tag, ZoomIn } from 'lucide-react';
import { createProgress, nested } from '../../../shared/progress.js';
import { api, post, put } from '../api.js';
import { loadPart } from '../parts.js';
import { chooseInstrument, combineTrades, inUnits, readTrades, withFee } from '../photo-text.js';
import { useApp } from '../state.jsx';
import { day, exactTime, localDate, localTime, perUnits, price, quantity, readTime, unitPrice as shownPrice } from '../format.js';
import { Loader, Loading } from './Loader.jsx';
import { chooseFor, doubtLines, PhotoTrades, rowFrom, savedTransactions } from './PhotoTrades.jsx';
import { FeeField, feeBody, payableInYen, readNumber, tidy, toNumber, UnitSwitch } from './TradeFields.jsx';
import { Button, Empty, Field, FormError, LoadError, Modal, PLATFORM, platformName, Segments, Tile, TimeField, useAction } from './ui.jsx';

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

// Moomoo lists the shares of several countries, and mutual funds; the other platforms have one list.
const MARKETS = { moomoo: [{ value: '', label: 'All' }, { value: 'US', label: 'US', currency: 'USD' }, { value: 'JP', label: 'Japan', currency: 'JPY' }, { value: 'HK', label: 'Hong Kong', currency: 'HKD' }, { value: 'FUND', label: 'Funds', fund: true }] };

const EMPTY_LIST = { items: [], more: false, loading: true, error: null, progress: { percent: 0, label: '' } };

function Picker({ type, holdings, platform: initial, query: firstQuery = '', onPick }) {
  const [platform, setPlatform] = useState(initial || 'csx');
  const [query, setQuery] = useState(firstQuery);
  const [market, setMarket] = useState('');
  const [list, setList] = useState(EMPTY_LIST);
  const markets = MARKETS[platform];
  const country = markets?.find((item) => item.value && item.value === market);
  const turn = useRef(0);
  const owned = type === 'WITHDRAW';

  async function load(offset = 0) {
    const current = ++turn.current;
    const label = query.trim() ? `Searching ${PLATFORM[platform].name} for "${query.trim()}"` : `Loading ${offset ? 'more of ' : ''}the ${country?.value === 'JP' ? 'Moomoo Japan' : country?.fund ? 'Moomoo fund' : PLATFORM[platform].name} list`;
    const report = (fraction) => {
      if (current === turn.current) setList((previous) => ({ ...previous, progress: { percent: Math.floor(fraction * 100), label } }));
    };
    setList((previous) => ({ ...previous, loading: true, error: null, progress: { percent: 0, label } }));
    try {
      const data = await api(`/instruments?${new URLSearchParams({ platform, q: query.trim(), offset, ...(country?.fund ? { type: 'fund' } : country ? { market } : {}) })}`, { report });
      if (current === turn.current) setList((previous) => ({ ...previous, items: offset ? [...previous.items, ...data.items] : data.items, more: data.more, loading: false, error: null }));
    } catch (error) {
      if (current === turn.current) setList((previous) => ({ ...previous, loading: false, error }));
    }
  }
  useEffect(() => {
    if (owned) return undefined;
    const timer = setTimeout(() => load(), query ? 300 : 0);
    return () => clearTimeout(timer);
  }, [platform, market, query, owned]);

  const match = query.trim().toLowerCase();
  const items = owned
    ? holdings.filter((row) => row.platform === platform && (!country || (country.fund ? row.type === 'Mutual fund' : row.currency === country.currency)) && row.quantity > 0 && `${row.symbol} ${row.name}`.toLowerCase().includes(match)).map((row) => ({ ...row, id: row.instrumentId }))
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
      {markets && <div className="market-filter"><Segments label="Country or kind" options={markets} value={market} onChange={(value) => { if (value !== market) { setMarket(value); setList(EMPTY_LIST); } }} /></div>}
      <Field label={owned ? 'Find a holding' : 'Find a stock, fund or coin'} icon={Search} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={country?.fund ? 'Name, code, or US equity' : 'Name or symbol'} autoComplete="off" autoFocus />
      <div className="pick-list" aria-busy={!owned && list.loading}>
        {!owned && list.error ? (
          <LoadError error={list.error} retry={() => load()} />
        ) : items.length ? (
          <>
            {items.map((item) => (
              <button key={item.id} type="button" onClick={() => onPick(item)}>
                <b>{item.symbol}</b>
                <span title={item.name}>{item.name}{item.hint && <i>{item.hint}</i>}</span>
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

function Details({ type, instrument, trade, photo, onSaved, onBack }) {
  const read = inUnits(photo?.read, instrument);
  const { toast, changed } = useApp();
  const { busy, error, progress, run } = useAction();
  const [date, setDate] = useState(read?.date || trade?.date || localDate());
  const [time, setTime] = useState(read?.time || readTime(trade?.time || '') || localTime());
  const payable = payableInYen(instrument);
  const [paidIn, setPaidIn] = useState(payable && (read?.money ? read.currency === 'JPY' : trade?.paidCurrency === 'JPY') ? 'JPY' : null);
  const [amount, setAmount] = useState(read?.money ? tidy(read.money, 8) : trade && !read?.quantity ? tidy(trade.paidMoney ?? trade.money, 8) : '');
  const [count, setCount] = useState(read?.quantity ? tidy(read.quantity, 8) : trade && !read?.money ? String(trade.quantity) : '');
  // Which of the two fields is calculated from the market price; null means the user typed both.
  const [auto, setAuto] = useState(read?.money && !read.quantity ? 'count' : read?.quantity && !read.money ? 'amount' : null);
  const readFee = read && (read.fee || (read.feePercent ?? null) !== null) ? read : null;
  const [feeUnit, setFeeUnit] = useState(((readFee || trade)?.feePercent ?? null) === null ? 'money' : '%');
  const [fee, setFee] = useState(tidy((readFee || trade)?.feePercent ?? ((readFee ? readFee.fee : trade?.paidFee ?? trade?.fee) || NaN), 8));
  const [note, setNote] = useState(trade?.note || '');
  const [quote, setQuote] = useState({ loading: true, progress: { percent: 0, label: `Looking up the ${instrument.symbol} price` } });
  const buying = type === 'BUY';
  const currency = paidIn || instrument.currency;
  const digits = ['KHR', 'JPY'].includes(currency) ? 0 : 2;
  // Japanese funds are sold in whole units and quoted per 10,000 of them.
  const units = instrument.priceUnits || 1;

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
        const data = await api(`/instruments/${instrumentId}/quote?${new URLSearchParams({ date, time, at, ...(trade ? { except: trade.id } : {}), ...(payable ? { paidIn: 'JPY' } : {}) })}`, { report });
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

  // The price in the currency the money is written in.
  const unitPrice = quote.price && (!paidIn || quote.paidRate) ? quote.price * (paidIn ? quote.paidRate : 1) : null;

  function changePaidIn(next) {
    const target = next === instrument.currency ? null : next;
    if (target === paidIn) return;
    setPaidIn(target);
    if (!quote.paidRate) return;
    const convert = (value) => (toNumber(value) > 0 ? tidy(target ? toNumber(value) * quote.paidRate : toNumber(value) / quote.paidRate, target ? 0 : 2) : value);
    if (auto !== 'amount') setAmount(convert(amount));
    if (feeUnit !== '%') setFee(convert(fee));
  }

  useEffect(() => {
    if (!unitPrice) {
      if (auto === 'count') setCount('');
      if (auto === 'amount') setAmount('');
      return;
    }
    if (auto === 'count') setCount(toNumber(amount) > 0 ? tidy(toNumber(amount) / unitPrice, units > 1 ? 0 : 8) : '');
    if (auto === 'amount') setAmount(toNumber(count) > 0 ? tidy(toNumber(count) * unitPrice, digits) : '');
  }, [unitPrice, auto, amount, count, digits, units]);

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
  const far = implied && unitPrice && !auto && Math.abs(implied / unitPrice - 1) > 0.2;

  function submit(event) {
    event.preventDefault();
    run(async (report) => {
      if (!at) throw new Error('Enter a valid date and time');
      const useAuto = unitPrice ? auto : null;
      const body = {
        instrumentId, type, date, time, at, note, background: true, ...(paidIn ? { paidIn } : {}),
        money: useAuto === 'amount' ? undefined : readNumber(amount, 'Money'),
        quantity: useAuto === 'count' ? undefined : readNumber(count, 'Quantity'),
        ...feeBody(fee, feeUnit),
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
          <small>{platformName(instrument)}, {instrument.currency}</small>
        </div>
        <div className="two">
          <Field label={buying ? 'Date bought' : 'Date withdrawn'} icon={CalendarDays} type="date" min="1990-01-01" max={localDate()} value={date} onChange={(event) => setDate(event.target.value)} hint={units > 1 ? 'The contract date, 約定日 in the app' : undefined} required />
          <TimeField value={time} onChange={setTime} />
        </div>
        <div className="quote" aria-live="polite">
          <Tag size={17} />
          {quote.loading ? <Loader {...quote.progress} />
            : quote.price ? <span>{buying || !quote.held ? '' : `Held then: ${quantity(quote.held)}. `}Price then: <b>{shownPrice(quote.price, instrument)}</b>{units > 1 && ` ${perUnits(instrument)}`}{paidIn && unitPrice ? `, or ${price(unitPrice, paidIn)}` : ''} <small>({quote.asOf?.length > 10 ? exactTime(quote.asOf) : day(quote.asOf)})</small></span>
            : <span>{quote.error || `No stored price for ${instrument.symbol} on this date. Enter both the money and the quantity.`}</span>}
        </div>
        <div className="two">
          <Field label={buying ? 'Money put in' : 'Money withdrawn'} icon={Banknote} inputMode="decimal" value={amount} onChange={(event) => editAmount(event.target.value)} placeholder={`0 ${currency}`} hint={auto === 'amount' && amount ? 'Calculated from the price. You can change it.' : `In ${currency}`} autoFocus
            action={payable && <UnitSwitch label="Money in" options={[instrument.currency, 'JPY']} value={currency} onChange={changePaidIn} />} />
          <Field
            label="Quantity" icon={Coins} inputMode="decimal" value={count} onChange={(event) => editCount(event.target.value)} placeholder="0"
            hint={auto === 'count' && count ? 'Calculated from the price. You can change it.' : units > 1 ? 'Units, 口 in the app' : 'Shares, units or coins'}
            action={!buying && quote.held > 0 && <button type="button" className="link" onClick={() => { setCount(String(quote.held)); setAuto('amount'); }}>Withdraw all</button>}
          />
        </div>
        {far && <p className="note warn">That works out to {shownPrice(implied, instrument, currency)} {perUnits(instrument) || 'each'}, against a market price of {shownPrice(unitPrice, instrument, currency)}. Check the numbers before saving.</p>}
        <div className="two">
          <FeeField value={fee} unit={feeUnit} onValue={setFee} onUnit={setFeeUnit} currency={currency} amount={amount} hint={buying ? 'Added to the money put in' : 'Taken off the money withdrawn'} />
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

const MAX_PHOTOS = 10;
const FIELDS = ['date', 'time', 'quantity', 'money'];

function PhotoSummary({ photo, instrument }) {
  const [large, setLarge] = useState(false);
  const read = inUnits(photo.read, instrument);
  const filled = [...FIELDS.filter((key) => read[key] !== null), ...(read.fee !== null || read.feePercent !== null ? ['fee'] : [])];
  const missing = FIELDS.filter((key) => read[key] === null);
  const other = instrument && photo.guess && photo.guess !== instrument.symbol ? photo.guess : null;
  const warnings = [
    read.several && 'The photo seems to show more than one trade. Only one is filled in, so crop the photo to a single trade if this is the wrong one.',
    read.unsure && 'Quantity times price does not match the money in the photo. Correct whichever was misread.',
    ...doubtLines(read),
    read.dateUnsure && read.date && `The date can be read two ways. It is filled in as ${day(read.date)}.`,
    other && `The photo looks like ${other}, but this entry is for ${instrument.symbol}.`,
    instrument && read.currency && read.currency !== instrument.currency && !(read.currency === 'JPY' && payableInYen(instrument)) && `The photo shows ${read.currency}, but ${instrument.symbol} is recorded in ${instrument.currency}.`,
    read.feeConverted && `The fee was paid in ${read.feeConverted} and is converted at the trade price.`,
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

function PhotoButton({ onFiles, compact, several }) {
  const input = useRef(null);
  useEffect(() => {
    const paste = (event) => {
      const files = [...(event.clipboardData?.files || [])].filter((item) => item.type.startsWith('image/'));
      if (!files.length) return;
      event.preventDefault();
      onFiles(files);
    };
    window.addEventListener('paste', paste);
    return () => window.removeEventListener('paste', paste);
  }, [onFiles]);
  return (
    <button
      type="button" className={compact ? 'link' : 'photo-drop'} onClick={() => input.current.click()} onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => { event.preventDefault(); if (event.dataTransfer.files.length) onFiles([...event.dataTransfer.files]); }}
    >
      {compact ? 'Use another photo' : <><ImageUp size={20} /><span><b>{several ? 'Fill in from photos' : 'Fill in from a photo'}</b><small>{several ? 'Choose, drop or paste. One photo may show several trades or your holdings.' : 'Choose, drop or paste a photo of the trade.'} It is read on this device and never uploaded.</small></span></>}
      <input ref={input} type="file" accept="image/*" multiple={several} hidden onClick={(event) => event.stopPropagation()} onChange={(event) => { const files = [...event.target.files]; event.target.value = ''; if (files.length) onFiles(files); }} />
    </button>
  );
}

export function TradeModal({ type: firstType, instrument: preset, trade, platform, holdings = [], onClose }) {
  const fixed = preset || trade || null;
  const [type, setType] = useState(firstType);
  const [instrument, setInstrument] = useState(fixed);
  const [photo, setPhoto] = useState(null);
  // Several trades found in one or more photos: { photos, rows }, and the entry whose investment is being chosen.
  const [several, setSeveral] = useState(null);
  const [picking, setPicking] = useState(null);
  const reading = useAction();
  const buying = type === 'BUY';
  const title = trade ? `Edit ${buying ? 'purchase' : 'withdrawal'}` : buying ? 'Record a purchase' : 'Record a withdrawal';

  const usePhoto = useRef(null);
  usePhoto.current = (files) => {
    if (reading.busy) return;
    reading.run(async (report) => {
      if (files.length > MAX_PHOTOS) throw new Error(`Choose at most ${MAX_PHOTOS} photos at a time.`);
      const today = localDate();
      const context = { platform: fixed?.platform || platform || instrument?.platform, held: holdings.map((row) => row.instrumentId) };
      const [loaded, ...steps] = createProgress([{ label: 'Loading the photo reader' }, ...files.map(() => ({ label: 'Reading the photo', weight: 12 })), { label: 'Finding the investments' }], nested(report));
      const matched = steps.pop();
      const { readPhoto } = await loadPart('photo', loaded);
      loaded(1);
      const results = [];
      for (const [index, file] of files.entries()) {
        const prefix = files.length > 1 ? `Photo ${index + 1} of ${files.length}: ` : '';
        results.push(await readPhoto(file, ({ percent, label }) => steps[index](percent / 100, prefix + label)));
        steps[index](1);
      }
      for (const [index, result] of results.entries()) {
        const symbols = result.read.symbols.slice(0, 60).map((item) => item.symbol);
        result.matches = symbols.length || result.read.words.length ? await api('/instruments/match', { method: 'POST', body: { symbols, words: result.read.words } }) : [];
        result.trades = combineTrades(...result.texts.map((content) => readTrades(content, result.matches, { today, ...context })));
        const choice = chooseInstrument(result.read, result.matches, context);
        const symbol = choice.instrument?.symbol || result.read.symbols[0]?.symbol || '';
        result.read = withFee(result.read, symbol);
        result.choice = choice;
        result.single = { read: result.read, symbol, instrument: choice.instrument || null, candidates: result.matches.filter((item) => item.symbol === symbol) };
        matched((index + 1) / results.length);
      }

      let trades = results.flatMap((result, index) => (result.trades.length ? result.trades : files.length > 1 && (result.read.quantity || result.read.money) ? [result.single] : []).map((item) => ({ ...item, photo: index })));
      if (fixed) trades = trades.filter((item) => item.symbol === fixed.symbol).map((item) => ({ ...item, instrument: { ...fixed, id: fixed.instrumentId ?? fixed.id } }));
      if (trades.length > 1 && !trade) {
        const saved = await savedTransactions();
        setPhoto(null);
        setSeveral({ photos: results.map((result) => result.preview), rows: trades.map((item) => rowFrom(item, { photo: item.photo, type, saved })) });
        return;
      }
      const [result] = results;
      const only = trades[0];
      const read = only?.read || result.read;
      setSeveral(null);
      setPhoto({ read, preview: results[only?.photo || 0].preview, guess: only?.symbol || result.choice.instrument?.symbol || (result.read.symbols[0]?.score >= 6 ? result.read.symbols[0].symbol : null), key: Date.now(), platform: result.choice.platform, query: result.choice.query });
      if (!trade && read.type) setType(read.type);
      if (!fixed) setInstrument(only?.instrument || result.choice.instrument || null);
    });
  };
  const onFiles = useCallback((files) => usePhoto.current(files), []);

  if (several && !reading.busy) {
    const setRows = (change) => setSeveral((current) => ({ ...current, rows: change(current.rows) }));
    const row = several.rows.find((item) => item.key === picking);
    return (
      <Modal key="several" large title="Trades from your photos" subtitle={row ? `Choose the investment for ${row.symbol || 'this entry'}` : 'Nothing is saved until you confirm'} onClose={onClose}>
        {row ? (
          <>
            <Picker type="BUY" holdings={holdings} platform={row.instrument?.platform || row.candidates[0]?.platform || platform} query={row.symbol} onPick={(item) => { setRows((rows) => rows.map((other) => (other.key === picking ? chooseFor(other, item) : other))); setPicking(null); }} />
            <footer><Button icon={ArrowLeft} onClick={() => setPicking(null)}>Back to the list</Button></footer>
          </>
        ) : (
          <>
            <PhotoTrades rows={several.rows} setRows={setRows} photos={several.photos} onPick={setPicking} onClose={onClose} />
            <div className="photo-again"><PhotoButton compact several onFiles={onFiles} /><FormError error={reading.error} /></div>
          </>
        )}
      </Modal>
    );
  }
  const subtitle = reading.busy ? 'This takes a few seconds' : instrument ? (buying ? 'When you bought, and how much you put in' : 'When you took money out, and how much') : 'Choose the platform, then the investment';
  return (
    <Modal wide title={title} subtitle={subtitle} onClose={onClose}>
      <div className="photo-area">
        {reading.busy ? <div className="photo-reading"><ScanText size={20} /><Loader percent={reading.progress.percent} label={reading.progress.label || 'Loading the photo reader'} /></div>
          : photo ? <PhotoSummary photo={photo} instrument={instrument} /> : <PhotoButton several={!trade} onFiles={onFiles} />}
        <FormError error={reading.error} />
        {photo && !reading.busy && (
          <div className="photo-actions">
            {!trade && <Segments label="Kind of entry" options={[{ value: 'BUY', label: 'Purchase', icon: ArrowUpRight }, { value: 'WITHDRAW', label: 'Withdrawal', icon: ArrowDownToLine }]} value={type} onChange={setType} />}
            <PhotoButton compact several={!trade} onFiles={onFiles} />
          </div>
        )}
      </div>
      {!reading.busy && (instrument
        ? <Details key={photo?.key || 'typed'} type={type} instrument={instrument} trade={trade} photo={photo} onSaved={onClose} onBack={fixed ? null : () => setInstrument(null)} />
        : <Picker key={`${photo?.key}${type}`} type={type} holdings={holdings} platform={photo?.platform || platform} query={photo?.query} onPick={(item) => { reading.clear(); setInstrument(item); }} />)}
    </Modal>
  );
}