import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react';
import { Button } from './ui.jsx';

const STEPS = [
  { target: 'overview', side: true, title: 'Start here', text: 'The overview adds up all your platforms: what you put in, what it is worth now, and the difference.' },
  { target: 'buy', title: 'Record what you bought', text: 'Pick a stock, fund or coin, then the day you bought it and the money you put in. The price for that day is looked up for you.' },
  { target: 'withdraw', title: 'Record money you took out', text: 'Withdrawals keep the profit figure true. Enter an amount or a quantity, or withdraw everything.' },
  { target: 'chart', title: 'Watch profit and loss', text: 'One point is stored for every day since your first purchase. Change the period, or compare value with the money you put in.' },
  { target: 'platforms', side: true, title: 'One page per platform', text: 'See Cambodia CSX, Binance, Moomoo and Fidelity NetBenefits on their own, each with its own chart.' },
  { target: 'account', side: true, title: 'Protect your account', text: 'Turn on two-factor authentication here so a stolen password is not enough to get in.' },
  { target: 'help', side: true, title: 'See this again', text: 'This button restarts the tour whenever you want it.' },
];

export function Tour({ onDone, onNarrow }) {
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState(null);
  const card = useRef(null);
  const step = STEPS[index];
  const last = index === STEPS.length - 1;

  useLayoutEffect(() => {
    onNarrow(Boolean(step.side) && window.innerWidth <= 900);
    let frame;
    const started = performance.now();
    const place = () => {
      const element = document.querySelector(`[data-tour="${step.target}"]`);
      const rect = element?.getBoundingClientRect();
      if (rect?.width) {
        const width = Math.min(340, window.innerWidth - 24);
        const height = card.current?.offsetHeight || 190;
        const beside = rect.right + width + 24 < window.innerWidth && rect.width < 400;
        const below = rect.bottom + height + 20 < window.innerHeight;
        const top = beside ? rect.top - 6 : below ? rect.bottom + 14 : rect.top - height - 14;
        setBox({
          spot: { left: rect.left - 6, top: rect.top - 6, width: rect.width + 12, height: rect.height + 12 },
          card: { width, left: Math.max(12, Math.min(beside ? rect.right + 18 : rect.left, window.innerWidth - width - 12)), top: Math.max(12, Math.min(top, window.innerHeight - height - 12)) },
        });
      }
      // The page may still be loading or scrolling when a step opens, so follow the target for a moment.
      if (performance.now() - started < 1500) frame = requestAnimationFrame(place);
    };
    document.querySelector(`[data-tour="${step.target}"]`)?.scrollIntoView({ block: 'center' });
    place();
    window.addEventListener('resize', place);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', place);
    };
  }, [index]);

  useEffect(() => {
    card.current?.querySelector('.primary')?.focus();
    const onKey = (event) => {
      if (event.key === 'Escape') onDone();
      if (event.key === 'ArrowRight' && !last) setIndex(index + 1);
      if (event.key === 'ArrowLeft' && index) setIndex(index - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index]);

  return (
    <div className="tour">
      {box && <div className="tour-spot" style={box.spot} />}
      <div ref={card} className="tour-card" role="dialog" aria-modal="true" aria-label={step.title} style={box?.card || { left: 12, top: 12 }}>
        <button className="icon-button small" aria-label="Close tour" onClick={onDone}><X size={16} /></button>
        <small>{index + 1} of {STEPS.length}</small>
        <h2>{step.title}</h2>
        <p>{step.text}</p>
        <footer>
          {index > 0 && <Button icon={ArrowLeft} onClick={() => setIndex(index - 1)}>Back</Button>}
          <span className="spacer" />
          <Button kind="primary" icon={last ? Check : ArrowRight} onClick={() => (last ? onDone() : setIndex(index + 1))}>{last ? 'Finish' : 'Next'}</Button>
        </footer>
      </div>
    </div>
  );
}
