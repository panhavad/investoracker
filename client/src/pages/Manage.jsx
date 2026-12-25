import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Activity, CalendarClock, CalendarDays, CalendarPlus, CircleAlert, CircleCheck, Clock3, Fingerprint, Hash, Hourglass, KeyRound, LayoutTemplate, Mail, NotebookPen,
  Pencil, Plus, RefreshCw, RotateCcw, Save, ShieldCheck, ShieldOff, Smartphone, Ticket, Trash2, Unlink, UserCheck, UserPlus, UserRound, UserRoundCog, Ban,
} from 'lucide-react';
import { api, patch, post, put, remove } from '../api.js';
import { useApp, useLoad } from '../state.jsx';
import { ago, day, dayTime, plural } from '../format.js';
import { Button, Confirm, CopyButton, Empty, Field, FormError, GoogleMark, LoadError, Modal, PasswordField, Segments, Toggle, useAction } from '../components/ui.jsx';
import { Loader, Loading } from '../components/Loader.jsx';

const UNITS = [['day', 'days'], ['week', 'weeks'], ['month', 'months'], ['year', 'years']];
const duration = (amount, unit) => `${amount} ${unit}${amount === 1 ? '' : 's'}`;

function DurationFields({ value, onChange }) {
  return (
    <div className="two">
      <Field label="Duration" icon={Hash} type="number" min="1" max="1000" value={value.amount} onChange={(event) => onChange({ ...value, amount: event.target.value })} required />
      <Field as="select" label="Unit" icon={CalendarClock} value={value.unit} onChange={(event) => onChange({ ...value, unit: event.target.value })}>
        {UNITS.map(([unit, label]) => <option key={unit} value={unit}>{label}</option>)}
      </Field>
    </div>
  );
}

const PASSWORD_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
const suggestPassword = () => Array.from(crypto.getRandomValues(new Uint32Array(14)), (n) => PASSWORD_LETTERS[n % PASSWORD_LETTERS.length]).join('');

function TemporaryPassword({ value, onChange }) {
  return (
    <Field
      label="Temporary password" icon={KeyRound} value={value} onChange={(event) => onChange(event.target.value)} minLength={10} required autoComplete="off" spellCheck="false"
      hint="Send it to the user yourself. They have to replace it when they sign in." action={<CopyButton value={value} label="Copy password" />}
    />
  );
}

function AddUser({ onClose, onDone }) {
  const { busy, error, progress, run } = useAction();
  const [form, setForm] = useState({ name: '', email: '', password: suggestPassword(), role: 'user', expires: '' });
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  return (
    <Modal title="Add a user" subtitle="Users you add are approved straight away" onClose={onClose}>
      <form onSubmit={(event) => { event.preventDefault(); run(async (report) => { await post('/admin/users', { ...form, expiresAt: endOfDay(form.expires) }, report); onDone(`${form.name} was added`); }); }}>
        <div className="modal-body">
          <Field label="Name" icon={UserRound} value={form.name} onChange={set('name')} maxLength={80} required autoFocus />
          <Field label="Email" icon={Mail} type="email" value={form.email} onChange={set('email')} required />
          <TemporaryPassword value={form.password} onChange={(password) => setForm({ ...form, password })} />
          <div className="two">
            <Field as="select" label="Role" icon={UserRoundCog} value={form.role} onChange={set('role')}><option value="user">User</option><option value="admin">Administrator</option></Field>
            <Field label="Expires on (optional)" icon={CalendarDays} type="date" value={form.expires} onChange={set('expires')} disabled={form.role === 'admin'} />
          </div>
          <FormError error={error} />
        </div>
        <footer><Button type="submit" kind="primary" icon={UserPlus} busy={busy} progress={progress}>Add user</Button></footer>
      </form>
    </Modal>
  );
}

const endOfDay = (date) => (date ? new Date(`${date}T23:59:59`).toISOString() : null);
const dateInput = (iso) => {
  if (!iso) return '';
  const local = new Date(iso);
  return new Date(local.getTime() - local.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

function ManageUser({ user, onClose, onDone }) {
  const { busy, error, progress, run } = useAction();
  const [tab, setTab] = useState('access');
  const [name, setName] = useState(user.name);
  const [role, setRole] = useState(user.role);
  const [expires, setExpires] = useState(dateInput(user.expiresAt));
  const [period, setPeriod] = useState({ amount: 1, unit: 'month' });
  const [password, setPassword] = useState(suggestPassword);
  const submit = (job, message) => (event) => {
    event.preventDefault();
    run(async (report) => {
      await job(report);
      onDone(message);
    });
  };
  return (
    <Modal title={user.name} subtitle={user.email} onClose={onClose}>
      <div className="modal-tabs">
        <Segments label="Section" value={tab} onChange={setTab} options={[{ value: 'access', label: 'Access', icon: UserRoundCog }, ...(user.role === 'user' ? [{ value: 'renew', label: 'Renew', icon: CalendarPlus }] : []), { value: 'password', label: 'Password', icon: KeyRound }]} />
      </div>
      {tab === 'access' && (
        <form onSubmit={submit((report) => patch(`/admin/users/${user.id}`, { name, role, expiresAt: expires === dateInput(user.expiresAt) ? user.expiresAt : endOfDay(expires) }, report), 'User updated')}>
          <div className="modal-body">
            <Field label="Name" icon={UserRound} value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required />
            <Field as="select" label="Role" icon={UserRoundCog} value={role} onChange={(event) => setRole(event.target.value)}><option value="user">User</option><option value="admin">Administrator</option></Field>
            <Field label="Expires on" icon={CalendarDays} type="date" value={role === 'admin' ? '' : expires} onChange={(event) => setExpires(event.target.value)} disabled={role === 'admin'}
              hint={role === 'admin' ? 'Administrators do not expire' : 'Leave empty for no expiration. Access ends at the end of that day.'}
              action={expires && role !== 'admin' && <button type="button" className="link" onClick={() => setExpires('')}>Never expires</button>} />
            <FormError error={error} />
          </div>
          <footer><Button type="submit" kind="primary" icon={Save} busy={busy} progress={progress}>Save</Button></footer>
        </form>
      )}
      {tab === 'renew' && (
        <form onSubmit={submit((report) => post(`/admin/users/${user.id}/renew`, { amount: Number(period.amount), unit: period.unit }, report), `${user.name} was renewed`)}>
          <div className="modal-body">
            <p>{user.expiresAt ? `${user.expired ? 'Expired' : 'Expires'} on ${day(user.expiresAt)}. The time is added from ${user.expired ? 'today' : 'that date'}.` : 'This account never expires. Renewing gives it an end date, counted from today.'}</p>
            <DurationFields value={period} onChange={setPeriod} />
            <FormError error={error} />
          </div>
          <footer><Button type="submit" kind="primary" icon={CalendarPlus} busy={busy} progress={progress}>Renew without a key</Button></footer>
        </form>
      )}
      {tab === 'password' && (
        <form onSubmit={submit((report) => post(`/admin/users/${user.id}/reset-password`, { password }, report), `Password of ${user.name} was reset`)}>
          <div className="modal-body">
            <p>Resetting signs {user.name} out everywhere.</p>
            <TemporaryPassword value={password} onChange={setPassword} />
            <FormError error={error} />
          </div>
          <footer>
            {user.twoFactor && <Button icon={ShieldOff} busy={busy} progress={progress} onClick={submit((report) => post(`/admin/users/${user.id}/reset-2fa`, {}, report), 'Two-factor authentication was turned off for this user')}>Turn off two-factor</Button>}
            <Button type="submit" kind="primary" icon={RotateCcw} busy={busy} progress={progress}>Reset password</Button>
          </footer>
        </form>
      )}
    </Modal>
  );
}

function UserState({ user }) {
  if (user.status === 'pending') return <span className="pill amber"><Hourglass size={13} />Waiting</span>;
  if (user.expired) return <span className="pill red"><Clock3 size={13} />Expired</span>;
  return <span className="pill green"><CircleCheck size={13} />Active</span>;
}

export function AdminUsers() {
  const { user: me, toast, changed } = useApp();
  const users = useLoad('Loading user accounts', (report) => api('/admin/users', { report }), []);
  const { data, error, reload } = users;
  const approval = useAction();
  const [approving, setApproving] = useState(null);
  const [adding, setAdding] = useState(false);
  const [managing, setManaging] = useState(null);
  const [removing, setRemoving] = useState(null);
  const done = (message) => {
    setAdding(false);
    setManaging(null);
    toast(message);
    changed();
    reload();
  };
  const approve = (user) => {
    setApproving(user.id);
    approval.run(async (report) => {
      try {
        await patch(`/admin/users/${user.id}`, { status: 'active' }, report);
        done(`${user.name} can now use the application`);
      } catch (problem) {
        toast(problem.message, 'error');
      }
    });
  };  if (error && !data) return <LoadError error={error} retry={reload} />;
  return (
    <>
      <div className="page-head">
        <div><h2>Users</h2><p>{data ? `${plural(data.length, 'account')}, ${data.filter((user) => user.status === 'pending').length} waiting for approval` : 'Accounts on this server'}</p></div>
        <div className="actions"><Button kind="primary" icon={UserPlus} onClick={() => setAdding(true)}>Add user</Button></div>
      </div>
      <section className="card flush">
        {!data ? <Loading of={[users]} skeleton="rows" /> : <div className="table-wrap">
          <table>
            <thead><tr><th>User</th><th>Role</th><th>Status</th><th>Expires</th><th>Two-factor</th><th>Last sign-in</th><th aria-label="Actions" /></tr></thead>
            <tbody>
              {data.map((user) => (
                <tr key={user.id}>
                  <td><div className="asset"><span className="avatar">{user.name.slice(0, 1).toUpperCase()}</span><div><b>{user.name}{user.id === me.id && ' (you)'}</b><small>{user.email}</small></div></div></td>
                  <td data-label="Role">{user.role === 'admin' ? 'Administrator' : 'User'}</td>
                  <td data-label="Status"><UserState user={user} /></td>
                  <td data-label="Expires">{user.expiresAt ? day(user.expiresAt) : 'Never'}</td>
                  <td data-label="Two-factor">{user.twoFactor ? 'On' : 'Off'}</td>
                  <td data-label="Last sign-in">{ago(user.lastLoginAt)}</td>
                  <td className="actions">
                    {user.id !== me.id && (
                      <>
                        {user.status === 'pending' && <Button kind="primary small" icon={UserCheck} busy={approval.busy && approving === user.id} progress={approval.progress} onClick={() => approve(user)}>Approve</Button>}
                        <button className="icon-button small" title="Manage" aria-label={`Manage ${user.name}`} onClick={() => setManaging(user)}><Pencil size={15} /></button>
                        <button className="icon-button small" title="Remove" aria-label={`Remove ${user.name}`} onClick={() => setRemoving(user)}><Trash2 size={15} /></button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>}
      </section>
      {adding && <AddUser onClose={() => setAdding(false)} onDone={done} />}
      {managing && <ManageUser user={managing} onClose={() => setManaging(null)} onDone={done} />}
      {removing && <Confirm title={`Remove ${removing.name}?`} message="The account and all of its transactions and history are deleted. This cannot be undone." action="Remove user" icon={Trash2} onClose={() => setRemoving(null)} onConfirm={async (report) => { await remove(`/admin/users/${removing.id}`, report); done(`${removing.name} was removed`); }} />}
    </>
  );
}

function CreateLicenses({ onClose, onDone }) {
  const { busy, error, progress, run } = useAction();
  const [period, setPeriod] = useState({ amount: 1, unit: 'year' });
  const [count, setCount] = useState(1);
  const [note, setNote] = useState('');
  return (
    <Modal title="Generate license keys" subtitle="Each key works once and adds this much time to an account" onClose={onClose}>
      <form onSubmit={(event) => { event.preventDefault(); run(async (report) => onDone(await post('/admin/licenses', { amount: Number(period.amount), unit: period.unit, count: Number(count), note }, report))); }}>
        <div className="modal-body">
          <DurationFields value={period} onChange={setPeriod} />
          <Field label="How many keys" icon={Ticket} type="number" min="1" max="100" value={count} onChange={(event) => setCount(event.target.value)} required />
          <Field label="Note (optional)" icon={NotebookPen} value={note} onChange={(event) => setNote(event.target.value)} maxLength={120} placeholder="Who it is for" />
          <FormError error={error} />
        </div>
        <footer><Button type="submit" kind="primary" icon={KeyRound} busy={busy} progress={progress}>Generate</Button></footer>
      </form>
    </Modal>
  );
}

export function AdminLicenses() {
  const { toast } = useApp();
  const licenses = useLoad('Loading license keys', (report) => api('/admin/licenses', { report }), []);
  const { data, error, reload } = licenses;
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState(null);
  const states = { available: ['green', CircleCheck, 'Available'], used: ['blue', UserCheck, 'Used'], revoked: ['red', Ban, 'Revoked'] };
  if (error && !data) return <LoadError error={error} retry={reload} />;
  return (
    <>
      <div className="page-head">
        <div><h2>License keys</h2><p>An expired user enters a key to reactivate their account</p></div>
        <div className="actions"><Button kind="primary" icon={Plus} onClick={() => setCreating(true)}>Generate keys</Button></div>
      </div>
      <section className="card flush">
        {!data ? <Loading of={[licenses]} skeleton="rows" /> : data.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Key</th><th>Adds</th><th>Status</th><th>Used by</th><th>Created</th><th>Note</th><th aria-label="Actions" /></tr></thead>
              <tbody>
                {data.map((item) => {
                  const [tint, Icon, label] = states[item.state];
                  return (
                    <tr key={item.id}>
                      <td><span className="key"><code>{item.key}</code>{item.state === 'available' && <CopyButton value={item.key} label="Copy key" />}</span></td>
                      <td data-label="Adds">{duration(item.amount, item.unit)}</td>
                      <td data-label="Status"><span className={`pill ${tint}`}><Icon size={13} />{label}</span></td>
                      <td data-label="Used by">{item.redeemedBy ? <>{item.redeemedBy}<small>{dayTime(item.redeemedAt)}</small></> : '-'}</td>
                      <td data-label="Created">{day(item.createdAt)}</td>
                      <td className="note-cell" data-label="Note">{item.note || '-'}</td>
                      <td className="actions">{item.state === 'available' && <button className="icon-button small" title="Revoke" aria-label={`Revoke key ${item.key}`} onClick={() => setRevoking(item)}><Ban size={15} /></button>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <Empty icon={KeyRound} title="No license keys yet" text="Generate a key with the duration you want, then send it to the user."><Button kind="primary" icon={Plus} onClick={() => setCreating(true)}>Generate keys</Button></Empty>}
      </section>
      {creating && <CreateLicenses onClose={() => setCreating(false)} onDone={(created) => { setCreating(false); toast(`${plural(created.length, 'key')} generated`); reload(); }} />}
      {revoking && <Confirm title="Revoke this key?" message={`${revoking.key} will stop working. Accounts already renewed are not affected.`} action="Revoke key" icon={Ban} onClose={() => setRevoking(null)} onConfirm={async (report) => { await post(`/admin/licenses/${revoking.id}/revoke`, {}, report); toast('Key revoked'); reload(); }} />}
    </>
  );
}

export function AdminSettings() {
  const { toast, loadConfig, config } = useApp();
  const settings = useLoad('Loading server settings', (report) => api('/admin/settings', { report }), []);
  const { data, error, reload } = settings;
  const google = useAction();
  const landing = useAction();
  const feeds = useAction();
  const [clientId, setClientId] = useState('');
  const [secret, setSecret] = useState('');
  useEffect(() => {
    if (data) setClientId(data.googleClientId);
  }, [data?.googleClientId]);
  if (error && !data) return <LoadError error={error} retry={reload} />;
  if (!data) return <Loading of={[settings]} skeleton="page" />;
  const save = async (body, message, report) => {
    await put('/admin/settings', body, (fraction) => report(fraction * 0.7));
    await Promise.all([reload(), loadConfig()]);
    toast(message);
  };
  return (
    <>
      <div className="page-head"><div><h2>Settings</h2><p>These apply to everyone on this server. Version {config.version}.</p></div></div>
      <div className="settings">
        <section className="card">
          <header className="card-head"><div><h2>Landing page</h2><p>What visitors see before they sign in</p></div></header>
          <Toggle icon={LayoutTemplate} label="Show the landing page" hint={data.landingEnabled ? 'Visitors see the introduction first' : 'Visitors go straight to the sign-in page'} checked={data.landingEnabled} disabled={landing.busy}
            onChange={(on) => landing.run((report) => save({ landingEnabled: on }, on ? 'Landing page is on' : 'Landing page is off', report))} />
          {landing.busy && <Loader percent={landing.progress.percent} label="Saving the landing page setting" />}
          <FormError error={landing.error} />
        </section>
        <form className="card" onSubmit={(event) => { event.preventDefault(); google.run(async (report) => { await save({ googleClientId: clientId, googleClientSecret: secret || undefined }, clientId ? 'Google sign-in saved' : 'Google sign-in removed', report); setSecret(''); }); }}>
          <header className="card-head">
            <div><h2>Google sign-in</h2><p>Create an OAuth client of type "Web application" in Google Cloud Console, then paste its details here</p></div>
            <span className={`pill ${config.googleEnabled ? 'green' : 'grey'}`}>{config.googleEnabled ? <CircleCheck size={13} /> : <Ban size={13} />}{config.googleEnabled ? 'On' : 'Off'}</span>
          </header>
          <Field label="Authorized redirect URI" icon={Fingerprint} value={data.googleRedirectUri} readOnly hint="Copy this into the Google client. It must match exactly." action={<CopyButton value={data.googleRedirectUri} label="Copy address" />} />
          <Field label="Client ID" icon={Fingerprint} value={clientId} onChange={(event) => setClientId(event.target.value)} placeholder="000000000000-example.apps.googleusercontent.com" autoComplete="off" spellCheck="false" hint="Clear this and save to turn Google sign-in off" />
          <PasswordField label="Client secret" icon={KeyRound} value={secret} onChange={(event) => setSecret(event.target.value)} placeholder={data.googleSecretSet ? 'Saved. Type to replace it.' : ''} autoComplete="new-password" hint="Stored encrypted and never shown again" />
          <FormError error={google.error} />
          <Button type="submit" kind="primary" icon={Save} busy={google.busy} progress={google.progress}>Save Google settings</Button>
        </form>
        <section className="card">
          <header className="card-head"><div><h2>Price sources</h2><p>Collected every {data.refreshMinutes} minutes</p></div>
            <Button icon={RefreshCw} busy={feeds.busy} progress={feeds.progress} onClick={() => feeds.run(async (report) => { await post('/admin/feeds/refresh', {}, report); await reload(); toast('All sources were read again'); })}>Collect now</Button></header>
          {feeds.busy && <Loader percent={feeds.progress.percent} label={feeds.progress.label || 'Contacting the price sources'} />}
          <ul className="feeds">
            {data.feeds.map((feed) => (
              <li key={feed.label}>
                {feed.error ? <CircleAlert size={18} className="down" /> : feed.at ? <CircleCheck size={18} className="up" /> : <Activity size={18} />}
                <div><b>{feed.label}</b><small>{feed.error || feed.detail}</small></div>
                <time>{feed.at ? ago(feed.at) : 'Not yet'}</time>
              </li>
            ))}
          </ul>
          <FormError error={feeds.error} />
        </section>
      </div>
    </>
  );
}

function TwoFactor() {
  const { user, setUser, toast } = useApp();
  const { busy, error, progress, run, clear } = useAction();
  const [setup, setSetup] = useState(null);
  const [codes, setCodes] = useState(null);
  const [disabling, setDisabling] = useState(false);
  const [code, setCode] = useState('');
  const close = () => {
    setSetup(null);
    setCodes(null);
    setDisabling(false);
    setCode('');
    clear();
  };
  return (
    <section className="card">
      <header className="card-head">
        <div><h2>Two-factor authentication</h2><p>Ask for a code from your phone after the password</p></div>
        <span className={`pill ${user.twoFactor ? 'green' : 'grey'}`}>{user.twoFactor ? <ShieldCheck size={13} /> : <ShieldOff size={13} />}{user.twoFactor ? 'On' : 'Off'}</span>
      </header>
      {!setup && <FormError error={error} />}
      {user.twoFactor
        ? <Button icon={ShieldOff} onClick={() => setDisabling(true)}>Turn off</Button>
        : <Button kind="primary" icon={Smartphone} busy={busy} progress={progress} onClick={() => run(async (report) => setSetup(await post('/auth/2fa/setup', {}, report)))}>Set up an authenticator app</Button>}
      {setup && !codes && (
        <Modal title="Connect your authenticator app" subtitle="Google Authenticator, Microsoft Authenticator, Authy and similar apps work" onClose={close}>
          <form onSubmit={(event) => { event.preventDefault(); run(async (report) => { const data = await post('/auth/2fa/enable', { code }, report); setCodes(data.recoveryCodes); setUser(data.user); }); }}>
            <div className="modal-body">
              <div className="qr"><img src={setup.qr} width="180" height="180" alt="QR code for your authenticator app" /><div><p>Scan this with the app. If you cannot scan, type this key instead:</p><span className="key"><code>{setup.secret.match(/.{1,4}/g).join(' ')}</code><CopyButton value={setup.secret} label="Copy key" /></span></div></div>
              <Field label="6-digit code from the app" icon={Hash} value={code} onChange={(event) => setCode(event.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={8} required autoFocus />
              <FormError error={error} />
            </div>
            <footer><Button type="submit" kind="primary" icon={ShieldCheck} busy={busy} progress={progress}>Turn on</Button></footer>
          </form>
        </Modal>
      )}
      {codes && (
        <Modal title="Save your recovery codes" subtitle="Each code signs you in once if you lose your phone. They are not shown again." onClose={close}>
          <div className="modal-body"><ul className="codes">{codes.map((item) => <li key={item}><code>{item}</code></li>)}</ul></div>
          <footer><span className="with-copy"><CopyButton value={codes.join('\n')} label="Copy all codes" />Copy all</span><Button kind="primary" icon={CircleCheck} onClick={() => { close(); toast('Two-factor authentication is on'); }}>I saved them</Button></footer>
        </Modal>
      )}
      {disabling && (
        <Modal title="Turn off two-factor authentication" onClose={close}>
          <form onSubmit={(event) => { event.preventDefault(); run(async (report) => { const data = await post('/auth/2fa/disable', { code }, report); setUser(data.user); close(); toast('Two-factor authentication is off'); }); }}>
            <div className="modal-body"><Field label="Code from your app, or a recovery code" icon={Hash} value={code} onChange={(event) => setCode(event.target.value)} autoComplete="one-time-code" maxLength={20} required autoFocus /><FormError error={error} /></div>
            <footer><Button type="submit" kind="danger" icon={ShieldOff} busy={busy} progress={progress}>Turn off</Button></footer>
          </form>
        </Modal>
      )}
    </section>
  );
}

export function Account() {
  const { user, setUser, toast, config } = useApp();
  const [params, setParams] = useSearchParams();
  const profile = useAction();
  const password = useAction();
  const google = useAction();
  const license = useAction();
  const [name, setName] = useState(user.name);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [key, setKey] = useState('');
  useEffect(() => {
    if (params.get('linked')) toast('Google account connected');
    if (params.get('error') === 'google_in_use') toast('That Google account is already used by another user', 'error');
    if (params.size) setParams({}, { replace: true });
  }, []);
  return (
    <>
      <div className="page-head"><div><h2>Account and security</h2><p>{user.email}</p></div></div>
      <div className="settings">
        <form className="card" onSubmit={(event) => { event.preventDefault(); profile.run(async (report) => { setUser((await post('/auth/profile', { name }, report)).user); toast('Name saved'); }); }}>
          <header className="card-head"><h2>Profile</h2></header>
          <Field label="Name" icon={UserRound} value={name} onChange={(event) => setName(event.target.value)} maxLength={80} autoComplete="name" required />
          <FormError error={profile.error} />
          <Button type="submit" kind="primary" icon={Save} busy={profile.busy} progress={profile.progress}>Save name</Button>
        </form>
        <TwoFactor />
        <form className="card" onSubmit={(event) => { event.preventDefault(); password.run(async (report) => { setUser((await post('/auth/password', { current, next }, report)).user); setCurrent(''); setNext(''); toast('Password changed. Other devices were signed out.'); }); }}>
          <header className="card-head"><div><h2>Password</h2><p>{user.hasPassword ? 'Changing it signs out your other devices' : 'You sign in with Google. Add a password to sign in without it too.'}</p></div></header>
          <input type="email" value={user.email} readOnly hidden autoComplete="username" />
          {user.hasPassword && <PasswordField label="Current password" icon={KeyRound} value={current} onChange={(event) => setCurrent(event.target.value)} autoComplete="current-password" required />}
          <PasswordField label="New password" icon={KeyRound} value={next} onChange={(event) => setNext(event.target.value)} autoComplete="new-password" minLength={10} hint="At least 10 characters" required />
          <FormError error={password.error} />
          <Button type="submit" kind="primary" icon={Save} busy={password.busy} progress={password.progress}>{user.hasPassword ? 'Change password' : 'Set password'}</Button>
        </form>
        {(config.googleEnabled || user.google) && (
          <section className="card">
            <header className="card-head"><div><h2>Google account</h2><p>{user.google ? 'Connected. You can sign in with Google.' : 'Connect it to sign in with one click'}</p></div></header>
            <FormError error={google.error} />
            {user.google
              ? <Button icon={Unlink} busy={google.busy} progress={google.progress} onClick={() => google.run(async (report) => { setUser((await post('/auth/google/unlink', {}, report)).user); toast('Google account disconnected'); })}>Disconnect</Button>
              : <a className="button" href="/api/auth/google/start?link=1"><GoogleMark />Connect Google</a>}
          </section>
        )}
        {user.role === 'user' && user.expiresAt && (
          <form className="card" onSubmit={(event) => { event.preventDefault(); license.run(async (report) => { const data = await post('/auth/redeem', { key }, report); setUser(data.user); setKey(''); toast(`Account extended to ${day(data.user.expiresAt)}`); }); }}>
            <header className="card-head"><div><h2>License</h2><p>Your account is active until {day(user.expiresAt)}. A key adds time to that date.</p></div></header>
            <Field label="License key" icon={KeyRound} value={key} onChange={(event) => setKey(event.target.value.toUpperCase())} placeholder="INVT-XXXXX-XXXXX-XXXXX-XXXXX" autoComplete="off" spellCheck="false" required />
            <FormError error={license.error} />
            <Button type="submit" kind="primary" icon={CalendarPlus} busy={license.busy} progress={license.progress}>Add time</Button>
          </form>
        )}
      </div>
    </>
  );
}
