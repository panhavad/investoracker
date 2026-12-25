import { HandCoins, Percent } from 'lucide-react';
import { money } from '../format.js';
import { Field } from './ui.jsx';

export const tidy = (value, digits) => (Number.isFinite(value) ? String(Number(value.toFixed(digits))) : '');
export const toNumber = (value) => Number(String(value).replace(/,/g, ''));

export function readNumber(value, label) {
  if (String(value).trim() === '') return undefined;
  const number = toNumber(value);
  if (!Number.isFinite(number)) throw new Error(`${label} must be a number`);
  return number;
}

// What the server expects: the fee either as money or as a percentage of the money.
export const feeBody = (value, unit) => ({ [unit === '%' ? 'feePercent' : 'fee']: readNumber(value, 'Fee') });

// Shares bought at Moomoo can be paid in yen, whatever currency they trade in.
export const payableInYen = (instrument) => instrument?.platform === 'moomoo' && instrument.currency !== 'JPY';

export function UnitSwitch({ label, options, value, onChange }) {
  return (
    <span className="unit-switch" role="group" aria-label={label}>
      {options.map((option) => <button key={option} type="button" aria-pressed={value === option} onClick={() => onChange(option)}>{option}</button>)}
    </span>
  );
}

export function FeeField({ value, unit, onValue, onUnit, currency, amount, hint, label = 'Fee (optional)' }) {
  const worth = unit === '%' && toNumber(value) > 0 && toNumber(amount) > 0 ? (toNumber(amount) * toNumber(value)) / 100 : null;
  return (
    <Field
      label={label} icon={unit === '%' ? Percent : HandCoins} inputMode="decimal" value={value} onChange={(event) => onValue(event.target.value)} placeholder="0"
      hint={worth ? `${money(worth, currency)} of the money` : hint}
      action={<UnitSwitch label="Fee in" options={[currency, '%']} value={unit === '%' ? '%' : currency} onChange={(option) => onUnit(option === '%' ? '%' : 'money')} />}
    />
  );
}
