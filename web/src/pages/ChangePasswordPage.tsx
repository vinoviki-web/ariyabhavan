import { useState, type FormEvent } from 'react';
import { api, ApiError, type User } from '../api';
import { AuthCard, AuthLayout, AuthStatus, LengthHint, PlainField } from './AuthLayout';

const messages: Record<string, { text: string; field: Field }> = {
  WRONG_CURRENT_PASSWORD: { text: 'The temporary password is wrong.', field: 'cur' },
  SAME_PASSWORD: { text: 'Choose a password different from the temporary one.', field: 'nw' },
  INVALID_INPUT: { text: 'The new password must be at least 8 characters.', field: 'nw' },
};
type Field = 'cur' | 'nw' | 'rp';

/** First sign-in: the temporary password must be replaced before the app can be used. */
export function ChangePasswordPage({ user, onDone }: { user: User; onDone: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [bad, setBad] = useState<Field | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const fail = (text: string, field: Field) => {
    setError(text);
    setBad(field);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!current) return fail('Enter the temporary password.', 'cur');
    if (next.length < 8) return fail('The new password must be at least 8 characters.', 'nw');
    if (next !== confirm) return fail('The two passwords do not match.', 'rp');
    setBusy(true);
    setError(null);
    try {
      await api.changePassword(current, next);
      setSaved(true);
    } catch (err) {
      const m = err instanceof ApiError ? messages[err.code] : undefined;
      if (m) fail(m.text, m.field);
      else fail(err instanceof ApiError ? 'Could not change the password.' : 'Cannot reach the server. Check the Wi-Fi, then try again.', 'nw');
    } finally {
      setBusy(false);
    }
  };

  if (saved) {
    return (
      <AuthLayout>
        <AuthCard title="You’re all set" subtitle="Your own password is saved.">
          <AuthStatus>Password saved. Any other device using your account was signed out.</AuthStatus>
          <button type="button" className="au-submit au-submit--sm" onClick={onDone}>
            Continue to the host screen
          </button>
        </AuthCard>
      </AuthLayout>
    );
  }

  const edit = (fn: () => void) => {
    fn();
    setError(null);
    setBad(null);
  };
  return (
    <AuthLayout>
      <AuthCard title={`Welcome, ${user.name}`} subtitle="Replace your temporary password before you continue." error={error}>
        <form className="au-form" onSubmit={submit} noValidate>
          <PlainField
            label="Temporary password"
            help="The one an admin gave you."
            type="password"
            autoComplete="current-password"
            value={current}
            invalid={bad === 'cur'}
            onChange={(e) => edit(() => setCurrent(e.currentTarget.value))}
          />
          <PlainField
            label="New password"
            type="password"
            autoComplete="new-password"
            value={next}
            invalid={bad === 'nw'}
            onChange={(e) => edit(() => setNext(e.currentTarget.value))}
          />
          <LengthHint length={next.length} />
          <PlainField
            label="Repeat new password"
            type="password"
            autoComplete="new-password"
            value={confirm}
            invalid={bad === 'rp'}
            onChange={(e) => edit(() => setConfirm(e.currentTarget.value))}
          />
          <button type="submit" className="au-submit au-submit--sm" disabled={busy}>
            {busy && <span className="au-spinner" aria-hidden="true" />}
            Save password
          </button>
          <span className="au-small" style={{ textAlign: 'center' }}>
            You can't use the app until the temporary password is replaced.
          </span>
        </form>
      </AuthCard>
    </AuthLayout>
  );
}
