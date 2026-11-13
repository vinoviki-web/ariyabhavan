import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import { AuthCard, AuthLayout, AuthStatus, LengthHint, PlainField } from './AuthLayout';

const emailOk = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

/** "Forgot password?": emails a one-time reset link (Q49). The same message shows for any email. */
export function ForgotPasswordPage({ onBack }: { onBack: () => void }) {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!emailOk(email)) {
      setError('Enter the email you sign in with.');
      setInvalid(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.forgotPassword(email);
      setSent(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) setWait('Too many attempts. Wait a minute.');
      else setError('Could not send. Try again.');
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <AuthLayout>
        <AuthCard title="Check your email" subtitle="The link is on its way.">
          <AuthStatus>
            If <b>{email}</b> belongs to a staff account, a reset link is on its way. It works for <b>30 minutes</b> and only once.
          </AuthStatus>
          <span className="au-small">Nothing arrived? Check spam, or ask an admin to reset your password.</span>
          <button type="button" className="au-secondary" onClick={onBack}>
            Back to sign in
          </button>
        </AuthCard>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <AuthCard title="Forgot password" subtitle="We email a link to choose a new password." error={error} wait={wait}>
        <form className="au-form" onSubmit={submit} noValidate>
          <PlainField
            label="Your sign-in email"
            type="email"
            autoComplete="username"
            placeholder="you@example.com"
            value={email}
            invalid={invalid}
            autoFocus
            onChange={(e) => {
              setEmail(e.currentTarget.value);
              setError(null);
              setInvalid(false);
            }}
          />
          <button type="submit" className="au-submit au-submit--sm" disabled={busy || !!wait}>
            {busy && <span className="au-spinner" aria-hidden="true" />}
            Send reset link
          </button>
          <span className="au-small">No email access? An admin can set a temporary password for you from Admin → Staff.</span>
          <button type="button" className="au-back" onClick={onBack}>
            ← Back to sign in
          </button>
        </form>
      </AuthCard>
    </AuthLayout>
  );
}

/** Opened from the emailed link (?reset=…): choose a new password. */
export function ResetPasswordPage({ token, onDone, onForgot }: { token: string; onDone: () => void; onForgot: () => void }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [bad, setBad] = useState<'nw' | 'rp' | null>(null);
  const [screen, setScreen] = useState<'form' | 'done' | 'invalid'>('form');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      setError('The new password must be at least 8 characters.');
      setBad('nw');
      return;
    }
    if (password !== confirm) {
      setError('The two passwords do not match.');
      setBad('rp');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.resetPassword(token, password);
      setScreen('done');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'RESET_LINK_INVALID') {
        setError(err.message);
        setScreen('invalid');
      } else {
        setError(err instanceof ApiError ? err.message : 'Cannot reach the server. Check the Wi-Fi, then try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  if (screen === 'done') {
    return (
      <AuthLayout>
        <AuthCard title="Password changed" subtitle="Sign in with your new password.">
          <AuthStatus>Your password is changed and you are signed out everywhere. Sign in again with the new one.</AuthStatus>
          <button type="button" className="au-submit au-submit--sm" onClick={onDone}>
            Go to sign in
          </button>
        </AuthCard>
      </AuthLayout>
    );
  }
  if (screen === 'invalid') {
    return (
      <AuthLayout>
        <AuthCard title="This link can’t be used" subtitle="Reset links work once, for 30 minutes." error={error}>
          <button type="button" className="au-submit au-submit--sm" onClick={onForgot}>
            Ask for a new link
          </button>
          <button type="button" className="au-back" onClick={onDone}>
            ← Back to sign in
          </button>
        </AuthCard>
      </AuthLayout>
    );
  }

  const edit = () => {
    setError(null);
    setBad(null);
  };
  return (
    <AuthLayout>
      <AuthCard title="Choose a new password" subtitle="From the link in your email." error={error}>
        <form className="au-form" onSubmit={submit} noValidate>
          <PlainField
            label="New password"
            type="password"
            autoComplete="new-password"
            value={password}
            invalid={bad === 'nw'}
            onChange={(e) => {
              setPassword(e.currentTarget.value);
              edit();
            }}
          />
          <LengthHint length={password.length} />
          <PlainField
            label="Repeat new password"
            type="password"
            autoComplete="new-password"
            value={confirm}
            invalid={bad === 'rp'}
            onChange={(e) => {
              setConfirm(e.currentTarget.value);
              edit();
            }}
          />
          <button type="submit" className="au-submit au-submit--sm" disabled={busy}>
            {busy && <span className="au-spinner" aria-hidden="true" />}
            Save password
          </button>
        </form>
      </AuthCard>
    </AuthLayout>
  );
}
