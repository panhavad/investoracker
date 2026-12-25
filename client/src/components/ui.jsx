import { useEffect, useId, useRef, useState } from 'react';
import { readTime } from '../format.js';
import { useApp } from '../state.jsx';
import { Bitcoin, CandlestickChart, Check, ChevronDown, CircleAlert, Clock, Copy, Eye, EyeOff, Landmark, LoaderCircle, Moon, PiggyBank, RefreshCw, Sun, X } from 'lucide-react';

export const PLATFORM = {
  csx: { name: 'Cambodia CSX', short: 'CSX', icon: Landmark, tint: 'blue', color: 'var(--blue)' },
  binance: { name: 'Binance', short: 'Binance', icon: Bitcoin, tint: 'amber', color: 'var(--amber)' },
  moomoo: { name: 'Moomoo', short: 'Moomoo', icon: CandlestickChart, tint: 'purple', color: 'var(--purple)' },
  fidelity: { name: 'Fidelity NetBenefits', short: 'Fidelity', icon: PiggyBank, tint: 'green', color: 'var(--green)' },
};

// Moomoo runs a separate service in each country; Tokyo shares are bought through Moomoo Japan.
export const platformName = (row) => (row.platform === 'moomoo' && row.currency === 'JPY' ? 'Moomoo Japan' : PLATFORM[row.platform].short);

export function Logo({ size = 30 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="var(--brand)" />
      <path d="M7 22l6-6 4 4 8-9" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M19.500 11H25v5.500" fill="none" stroke="#a9dcc4" strokeWidth="2.600" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Tile({ icon: Icon, tint = 'blue', size = 18 }) {
  return <span className={`tile ${tint}`}><Icon size={size} /></span>;
}

export function Field({ label, icon: Icon, hint, error, action, as: Tag = 'input', className = '', children, ...props }) {
  const id = useId();
  const note = error || hint;
  return (
    <div className={`field ${className}`}>
      <div className="field-top">
        <label htmlFor={id}>{label}</label>
        {action}
      </div>
      <div className={`control ${error ? 'invalid' : ''} ${Tag === 'textarea' ? 'tall' : ''}`}>
        <Icon size={17} aria-hidden="true" />
        <Tag id={id} aria-invalid={Boolean(error)} aria-describedby={note ? `${id}-note` : undefined} {...props}>{children}</Tag>
        {Tag === 'select' && <ChevronDown size={16} className="chevron" aria-hidden="true" />}
      </div>
      {note && <p id={`${id}-note`} className={error ? 'note bad' : 'note'}>{note}</p>}
    </div>
  );
}

// Always 24-hour with seconds, unlike the browser's own time field, which follows the language of the device.
export function TimeField({ label = 'Time', value, onChange, hint = '24-hour, with seconds' }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const valid = readTime(text);
  const edit = (input) => {
    const next = input.replace(/:{2,}/g, ':');
    const typing = next.length > text.length && /^(\d{2}|\d{2}:\d{2})$/.test(next);
    const shown = typing ? `${next}:` : next;
    setText(shown);
    if (/^\d{2}:\d{2}:\d{2}$/.test(shown) && readTime(shown)) onChange(readTime(shown));
  };
  const finish = () => {
    const time = readTime(text.replace(/:$/, ''));
    if (!time) return setText(value);
    setText(time);
    return time !== value && onChange(time);
  };
  return (
    <Field
      label={label} icon={Clock} value={text} onChange={(event) => edit(event.target.value)} onBlur={finish} onFocus={(event) => event.target.select()}
      onKeyDown={(event) => {
        if (event.key !== 'Enter') return;
        if (!readTime(text.replace(/:$/, ''))) event.preventDefault();
        else finish();
      }} inputMode="numeric" placeholder="14:30:05" maxLength={11} autoComplete="off" required
      hint={hint} error={text && !valid && !/^[\d:]{1,7}$/.test(text) ? 'Write the time like 14:30:05' : undefined}
    />
  );
}

export function PasswordField(props) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="password">
      <Field {...props} type={visible ? 'text' : 'password'} />
      <button type="button" className="icon-button small reveal" aria-label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible(!visible)}>
        {visible ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  );
}

export function Toggle({ icon: Icon, label, hint, checked, onChange, disabled }) {
  return (
    <label className="toggle-row">
      <Icon size={18} aria-hidden="true" />
      <span><strong>{label}</strong><small>{hint}</small></span>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <i aria-hidden="true" />
    </label>
  );
}

// While busy, a button shows how far its action is. `progress` comes from useAction.
export function Button({ busy, progress, icon: Icon, children, kind = '', type = 'button', ...props }) {
  const percent = progress?.percent ?? 0;
  return (
    <button type={type} className={`button ${kind} ${busy ? 'busy' : ''}`} {...props} disabled={busy || props.disabled} aria-busy={busy || undefined} style={busy ? { '--done': `${percent}%` } : undefined}>
      {busy ? <LoaderCircle size={16} className="spin" /> : Icon && <Icon size={16} />}
      {children}
      {busy && <b className="percent">{percent}%</b>}
    </button>
  );
}

export function ThemeButton() {
  const { theme, setTheme } = useApp();
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <button className="icon-button" data-tour="theme" aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode`} onClick={() => setTheme(next)}>
      {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  );
}
export function Modal({ title, subtitle, onClose, children, wide, large }) {
  const ref = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} className={large ? 'modal large' : wide ? 'modal wide' : 'modal'} aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header>
        <div><h2 id={titleId}>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
        <button className="icon-button" aria-label="Close" onClick={onClose}><X size={18} /></button>
      </header>
      {children}
    </dialog>
  );
}

export function Confirm({ title, message, action, icon, onConfirm, onClose }) {
  const { busy, error, progress, run } = useAction();
  return (
    <Modal title={title} onClose={onClose}>
      <div className="modal-body"><p>{message}</p><FormError error={error} /></div>
      <footer>
        <Button onClick={onClose}>Cancel</Button>
        <Button kind="danger" icon={icon} busy={busy} progress={progress} onClick={() => run(async (report) => { await onConfirm(report); onClose(); })}>{action}</Button>
      </footer>
    </Modal>
  );
}

// Runs something the user started. `run(job)` hands the job a report(fraction, label) function that feeds `progress`.
export function useAction() {
  const idle = { busy: false, error: null, progress: { percent: 0, label: '' } };
  const [state, setState] = useState(idle);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const run = async (job) => {
    setState({ ...idle, busy: true });
    const report = (fraction, label) => {
      if (alive.current) setState((previous) => ({ ...previous, progress: { percent: Math.floor(fraction * 100), label: label || previous.progress.label } }));
    };
    try {
      const result = await job(report);
      if (alive.current) setState(idle);
      return result;
    } catch (error) {
      if (alive.current) setState({ ...idle, error });
      return undefined;
    }
  };
  return { ...state, run, clear: () => setState(idle) };
}

export function FormError({ error }) {
  if (!error) return null;
  return <p className="form-error" role="alert"><CircleAlert size={17} />{error.message || error}</p>;
}

export function LoadError({ error, retry }) {
  return (
    <div className="empty">
      <CircleAlert size={24} />
      <p>{error.message}</p>
      <Button icon={RefreshCw} onClick={retry}>Try again</Button>
    </div>
  );
}

export function Empty({ icon: Icon, title, text, children }) {
  return (
    <div className="empty">
      <Icon size={26} />
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {children}
    </div>
  );
}

export function CopyButton({ value, label = 'Copy' }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="icon-button small"
      aria-label={done ? 'Copied' : label}
      title={done ? 'Copied' : label}
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check size={15} /> : <Copy size={15} />}
    </button>
  );
}

export function Segments({ label, options, value, onChange }) {
  return (
    <div className="segments" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)}>
          {option.icon && <option.icon size={15} />}{option.label}
        </button>
      ))}
    </div>
  );
}

export function GoogleMark() {
  return (
    <svg width="17" height="17" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#4285F4" d="M45.100 24.500c0-1.600-.1-3.100-.4-4.500H24v8.500h11.800c-.5 2.700-2.100 5-4.400 6.600v5.500h7.100c4.200-3.800 6.600-9.500 6.600-16.100z" />
      <path fill="#34A853" d="M24 46c5.900 0 10.900-2 14.500-5.300l-7.100-5.500c-2 1.300-4.500 2.100-7.400 2.100-5.700 0-10.600-3.900-12.300-9.100H4.300v5.700C7.900 41.100 15.400 46 24 46z" />
      <path fill="#FBBC05" d="M11.700 28.200c-.4-1.300-.7-2.700-.7-4.200s.2-2.900.7-4.200v-5.700H4.300C2.800 17.100 2 20.400 2 24s.8 6.900 2.300 9.900l7.400-5.700z" />
      <path fill="#EA4335" d="M24 10.700c3.200 0 6.100 1.100 8.400 3.300l6.300-6.300C34.900 4.100 29.900 2 24 2 15.400 2 7.900 6.900 4.300 14.100l7.400 5.700c1.700-5.200 6.600-9.100 12.300-9.100z" />
    </svg>
  );
}
