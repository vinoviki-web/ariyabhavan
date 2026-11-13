import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError, type User } from '../api';
import { AdminIcon, ArrowRightIcon, LockIcon, MailIcon } from '../ui/icons';
import { AuthCard, AuthLayout, IconField } from './AuthLayout';

const messages: Record<string, string> = {
  INVALID_CREDENTIALS: 'Wrong email or password.',
};
const emailOk = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

export function LoginPage({ onSignedIn, onForgot }: { onSignedIn: (user: User) => void; onForgot: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [bad, setBad] = useState<{ email?: boolean; password?: boolean }>({});
  // The server allows 10 tries a minute; after a 429 the button rests for that minute.
  const [wait, setWait] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!wait) return;
    const t = setTimeout(() => setWait(null), 60_000);
    return () => clearTimeout(t);
  }, [wait]);

  const edit = (fn: () => void) => {
    fn();
    setError(null);
    setBad({});
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!emailOk(email) || !password) {
      setError('Enter your email and password.');
      setBad({ email: !emailOk(email), password: !password });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onSignedIn((await api.login(email, password)).user);
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setWait('Too many attempts. Wait a minute, then try again.');
      } else if (err instanceof ApiError) {
        setError(messages[err.code] ?? 'Sign-in failed.');
        if (err.code === 'INVALID_CREDENTIALS') setBad({ email: true, password: true });
      } else {
        setError('Cannot reach the server. Check the Wi-Fi, then try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout showHelp>
      <AuthCard title="Welcome back" subtitle="Sign in to run the queue, the floor and walk-ins." error={error} wait={wait}>
        <form className="au-form" onSubmit={submit} noValidate>
          <div className="au-field-group">
            <label htmlFor="au-email" className="au-label">
              Work email
            </label>
            <IconField
              id="au-email"
              icon={<MailIcon />}
              type="email"
              autoComplete="username"
              placeholder="you@example.com"
              value={email}
              invalid={bad.email}
              onChange={(e) => edit(() => setEmail(e.currentTarget.value))}
            />
          </div>
          <div className="au-field-group">
            <div className="au-field-group__row">
              <label htmlFor="au-pass" className="au-label">
                Password
              </label>
              <button type="button" className="au-forgot-link" onClick={onForgot}>
                Forgot password?
              </button>
            </div>
            <IconField
              id="au-pass"
              icon={<LockIcon />}
              password
              autoComplete="current-password"
              placeholder="Your password"
              value={password}
              invalid={bad.password}
              onChange={(e) => edit(() => setPassword(e.currentTarget.value))}
            />
          </div>
          {busy ? (
            <button type="button" className="au-submit" data-busy="true" disabled>
              <span className="au-spinner" aria-hidden="true" />
              Signing in…
            </button>
          ) : (
            <button type="submit" className="au-submit" disabled={!!wait}>
              Sign in
              <ArrowRightIcon />
            </button>
          )}
          <div className="au-note">
            <span className="au-note__icon" aria-hidden="true">
              <AdminIcon size={18} />
            </span>
            <span>Use your own staff login, never a shared one. New staff get an account from an admin.</span>
          </div>
        </form>
      </AuthCard>
    </AuthLayout>
  );
}
