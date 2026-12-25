import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CircleCheck, Hash, KeyRound, LogIn, Mail, ShieldCheck, UserPlus, UserRound } from 'lucide-react';
import { post } from '../api.js';
import { useApp } from '../state.jsx';
import { Button, Field, FormError, Logo, PasswordField, PLATFORM, Tile, useAction } from '../components/ui.jsx';
import { ThemeButton } from '../components/Shell.jsx';

const GOOGLE_ERRORS = {
  google_off: 'Google sign-in is not set up on this server.',
  google_failed: 'Google sign-in did not finish. Try again.',
  google_link_first: 'An account with this email already exists. Sign in with your password, then connect Google under Account and security.',
};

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

export function Auth({ mode }) {
  const { config, user, stage, setUser, loadSession, loadConfig } = useApp();
  const { busy, error, run, clear } = useAction();
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '', code: '', setupCode: '' });
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  const registering = mode === 'register';
  const second = stage === '2fa';
  useEffect(() => {
    clear();
    document.title = `${second ? 'Verify' : registering ? 'Create account' : 'Sign in'} - Investoracker`;
  }, [mode, second]);

  if (user) return <Navigate to={location.state?.from?.startsWith('/app') ? location.state.from : '/app'} replace />;
  if (config.firstRun && !registering) return <Navigate to="/register" replace />;

  const submit = (event) => {
    event.preventDefault();
    run(async () => {
      if (second) {
        try {
          setUser((await post('/auth/2fa', { code: form.code })).user);
        } catch (problem) {
          if (problem.code === 'SIGNED_OUT') await loadSession();
          throw problem;
        }
        return;
      }
      const data = await post(registering ? '/auth/register' : '/auth/login', { name: form.name, email: form.email, password: form.password, ...(config.firstRun && registering ? { setupCode: form.setupCode } : {}) });
      if (data.stage === '2fa') await loadSession();
      else {
        setUser(data.user);
        loadConfig().catch(() => {});
      }
    });
  };

  const back = async () => {
    await run(() => post('/auth/logout'));
    await loadSession();
    navigate('/login');
  };
  const googleError = GOOGLE_ERRORS[params.get('error')];

  return (
    <div className="auth">
      <aside>
        <Link to="/" className="brand-line"><Logo />Investoracker</Link>
        <div>
          <h2>Know what your money did.</h2>
          <p>Record what you bought and when. Prices are collected for you, and every day since then becomes a point on your profit and loss chart.</p>
          <ul>{Object.values(PLATFORM).map((item) => <li key={item.name}><Tile icon={item.icon} tint={item.tint} />{item.name}</li>)}</ul>
        </div>
        <small>Version {config.version}</small>
      </aside>
      <main>
        <div className="auth-top">{config.landingEnabled && <Link to="/" className="more"><ArrowLeft size={16} />Home</Link>}<span className="spacer" /><ThemeButton /></div>
        <form onSubmit={submit}>
          {second ? (
            <>
              <h1>Enter your code</h1>
              <p>Open your authenticator app and type the 6-digit code. A recovery code works too.</p>
              <Field label="Authentication code" icon={Hash} value={form.code} onChange={set('code')} autoComplete="one-time-code" autoFocus required maxLength={20} />
              <FormError error={error} />
              <Button type="submit" kind="primary wide" busy={busy} icon={ShieldCheck}>Verify</Button>
              <Button kind="wide" icon={ArrowLeft} onClick={back}>Use another account</Button>
            </>
          ) : (
            <>
              <h1>{registering ? (config.firstRun ? 'Set up the administrator' : 'Create your account') : 'Sign in'}</h1>
              <p>{registering ? (config.firstRun ? 'This is the first account on this server, so it becomes the administrator.' : 'An administrator approves new accounts before they can be used.') : 'Welcome back. Your charts kept going while you were away.'}</p>
              {googleError && !error && <FormError error={googleError} />}
              {registering && <Field label="Name" icon={UserRound} value={form.name} onChange={set('name')} autoComplete="name" maxLength={80} required autoFocus />}
              <Field label="Email" icon={Mail} type="email" value={form.email} onChange={set('email')} autoComplete="email" required autoFocus={!registering} />
              <PasswordField label="Password" icon={KeyRound} value={form.password} onChange={set('password')} autoComplete={registering ? 'new-password' : 'current-password'} minLength={registering ? 10 : undefined} hint={registering ? 'At least 10 characters' : undefined} required />
              {registering && config.firstRun && config.setupCodeRequired && <Field label="Setup code" icon={ShieldCheck} value={form.setupCode} onChange={set('setupCode')} autoComplete="off" hint="The SETUP_CODE value set on the server" required />}
              <FormError error={error} />
              <Button type="submit" kind="primary wide" busy={busy} icon={registering ? UserPlus : LogIn}>{registering ? 'Create account' : 'Sign in'}</Button>
              {config.googleEnabled && <><div className="or">or</div><a className="button wide" href="/api/auth/google/start"><GoogleMark />Continue with Google</a></>}
              {!config.firstRun && <p className="switch">{registering ? <>Already registered? <Link to="/login">Sign in</Link></> : <>No account yet? <Link to="/register">Create one</Link></>}</p>}
            </>
          )}
        </form>
        <small className="auth-version">Investoracker {config.version}</small>
      </main>
    </div>
  );
}

// Illustrative figures for the landing page only; clearly labelled as an example in the interface.
const SAMPLE = [0, 6, 4, 11, 9, 17, 12, 8, 15, 22, 19, 27, 24, 31, 29, 38, 34, 43, 47, 44, 53];

function SamplePanel() {
  const width = 460;
  const x = (index) => (index / (SAMPLE.length - 1)) * width;
  const y = (value) => 128 - value * 2.1;
  const line = SAMPLE.map((value, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)} ${y(value).toFixed(1)}`).join('');
  return (
    <figure className="sample">
      <figcaption><span>Profit and loss</span><em>Example data</em></figcaption>
      <b>+$1,284.60</b>
      <svg viewBox={`0 0 ${width} 140`} preserveAspectRatio="none" aria-hidden="true">
        <path d={`${line}L${width} 140L0 140Z`} fill="var(--up)" opacity="0.12" />
        <path d={line} fill="none" stroke="var(--up)" strokeWidth="2.600" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </svg>
      <ul>
        {[['csx', 'ABC', '+4.1%'], ['binance', 'BTC', '+31.8%'], ['moomoo', 'NVDA', '+22.4%'], ['fidelity', 'FXAIX', '+12.7%']].map(([id, symbol, change]) => (
          <li key={id}><Tile icon={PLATFORM[id].icon} tint={PLATFORM[id].tint} /><b>{symbol}</b><span>{PLATFORM[id].name}</span><i className="up">{change}</i></li>
        ))}
      </ul>
    </figure>
  );
}

export function Landing() {
  const { config, user } = useApp();
  useEffect(() => {
    document.title = 'Investoracker - every investment in one place';
  }, []);
  if (user) return <Navigate to="/app" replace />;
  if (!config.landingEnabled) return <Navigate to="/login" replace />;
  return (
    <div className="landing">
      <header>
        <span className="brand-line"><Logo />Investoracker</span>
        <span className="spacer" />
        <ThemeButton />
        <Link className="button" to="/login"><LogIn size={16} />Sign in</Link>
      </header>
      <main>
        <section className="hero">
          <div>
            <h1>What you put in. What it is worth now.</h1>
            <p>Investoracker brings Cambodia CSX, Binance, Moomoo and Fidelity NetBenefits together, and charts your real profit and loss from the day you bought.</p>
            <div className="actions"><Link className="button primary large" to="/register">{config.firstRun ? 'Set up this server' : 'Create an account'}<ArrowRight size={17} /></Link><Link className="button large" to="/login">Sign in</Link></div>
          </div>
          <SamplePanel />
        </section>
        <section className="how">
          <h2>Three entries, then it runs itself</h2>
          <ol>
            <li><h3>Choose what you own</h3><p>Search the full list for each platform: every CSX company, Binance coins, US and Asian stocks, ETFs and Fidelity funds.</p></li>
            <li><h3>Say when and how much</h3><p>Enter the date and the money. The price on that day is found for you, and share splits are handled.</p></li>
            <li><h3>Take money out honestly</h3><p>Record withdrawals too, so profit stays correct after you sell part or all of a holding.</p></li>
          </ol>
        </section>
        <section className="facts">
          <h2>Built to be trusted with numbers</h2>
          <ul>
            {['Prices collected every few minutes, and a point stored for every day', 'Dollars and riel, using the official daily exchange rate', 'Two-factor authentication and Google sign-in', 'Runs on your own server, so your records stay with you'].map((line) => <li key={line}><CircleCheck size={19} />{line}</li>)}
          </ul>
        </section>
      </main>
      <footer>Investoracker {config.version}<span className="spacer" />Figures are for record keeping and are not financial advice.</footer>
    </div>
  );
}
