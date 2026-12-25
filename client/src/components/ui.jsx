import { useEffect, useId, useRef, useState } from 'react';
import { Bitcoin, CandlestickChart, Check, ChevronDown, CircleAlert, Copy, Eye, EyeOff, Landmark, LoaderCircle, PiggyBank, RefreshCw, X } from 'lucide-react';

export const PLATFORM = {
  csx: { name: 'Cambodia CSX', short: 'CSX', icon: Landmark, tint: 'blue', color: 'var(--blue)' },
  binance: { name: 'Binance', short: 'Binance', icon: Bitcoin, tint: 'amber', color: 'var(--amber)' },
  moomoo: { name: 'Moomoo', short: 'Moomoo', icon: CandlestickChart, tint: 'purple', color: 'var(--purple)' },
  fidelity: { name: 'Fidelity NetBenefits', short: 'Fidelity', icon: PiggyBank, tint: 'green', color: 'var(--green)' },
};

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

export function Button({ busy, icon: Icon, children, kind = '', type = 'button', ...props }) {
  return (
    <button type={type} className={`button ${kind}`} {...props} disabled={busy || props.disabled}>
      {busy ? <LoaderCircle size={16} className="spin" /> : Icon && <Icon size={16} />}
      {children}
    </button>
  );
}

export function Modal({ title, subtitle, onClose, children, wide }) {
  const ref = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} className={wide ? 'modal wide' : 'modal'} aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header>
        <div><h2 id={titleId}>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
        <button className="icon-button" aria-label="Close" onClick={onClose}><X size={18} /></button>
      </header>
      {children}
    </dialog>
  );
}

export function Confirm({ title, message, action, icon, onConfirm, onClose }) {
  const { busy, error, run } = useAction();
  return (
    <Modal title={title} onClose={onClose}>
      <div className="modal-body"><p>{message}</p><FormError error={error} /></div>
      <footer>
        <Button onClick={onClose}>Cancel</Button>
        <Button kind="danger" icon={icon} busy={busy} onClick={() => run(async () => { await onConfirm(); onClose(); })}>{action}</Button>
      </footer>
    </Modal>
  );
}

export function useAction() {
  const [state, setState] = useState({ busy: false, error: null });
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const run = async (job) => {
    setState({ busy: true, error: null });
    try {
      const result = await job();
      if (alive.current) setState({ busy: false, error: null });
      return result;
    } catch (error) {
      if (alive.current) setState({ busy: false, error });
      return undefined;
    }
  };
  return { ...state, run, clear: () => setState({ busy: false, error: null }) };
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
