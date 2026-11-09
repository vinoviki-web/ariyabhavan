import { Alert, Anchor, Button, Center, Paper, PasswordInput, Stack, Text, TextInput, Title } from '@mantine/core';
import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';

/** "Forgot password?": emails a one-time reset link (Q49). */
export function ForgotPasswordPage({ onBack }: { onBack: () => void }) {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.forgotPassword(email);
      setSent(true);
    } catch (err) {
      setError(err instanceof ApiError && err.status === 429 ? 'Too many attempts. Wait a minute.' : 'Could not send. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Center h="100vh" p="md">
      <Paper withBorder shadow="sm" p="xl" w="100%" maw={380}>
        {sent ? (
          <Stack>
            <Title order={3}>Check your email</Title>
            <Text size="sm">If {email} belongs to a staff account, a reset link is on its way. It works for 30 minutes.</Text>
            <Anchor component="button" type="button" onClick={onBack} size="sm">
              Back to sign in
            </Anchor>
          </Stack>
        ) : (
          <form onSubmit={submit}>
            <Stack>
              <Title order={3}>Forgot password</Title>
              <Text size="sm" c="dimmed">
                Enter your sign-in email and we'll send you a link to choose a new password. You can also ask an admin to reset it.
              </Text>
              {error && <Alert color="red">{error}</Alert>}
              <TextInput label="Email" type="email" required value={email} onChange={(e) => setEmail(e.currentTarget.value)} data-autofocus />
              <Button type="submit" loading={busy}>
                Send reset link
              </Button>
              <Anchor component="button" type="button" onClick={onBack} size="sm">
                Back to sign in
              </Anchor>
            </Stack>
          </form>
        )}
      </Paper>
    </Center>
  );
}

/** Opened from the emailed link (?reset=…): choose a new password. */
export function ResetPasswordPage({ token, onDone }: { token: string; onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password !== confirm) return setError('The two passwords do not match.');
    setBusy(true);
    setError(null);
    try {
      await api.resetPassword(token, password);
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Cannot reach the server.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Center h="100vh" p="md">
      <Paper withBorder shadow="sm" p="xl" w="100%" maw={380}>
        {done ? (
          <Stack>
            <Title order={3}>Password changed</Title>
            <Text size="sm">Sign in with your new password.</Text>
            <Button onClick={onDone}>Go to sign in</Button>
          </Stack>
        ) : (
          <form onSubmit={submit}>
            <Stack>
              <Title order={3}>Choose a new password</Title>
              {error && <Alert color="red">{error}</Alert>}
              <PasswordInput label="New password" description="At least 8 characters" required minLength={8} value={password} onChange={(e) => setPassword(e.currentTarget.value)} />
              <PasswordInput label="Repeat new password" required value={confirm} onChange={(e) => setConfirm(e.currentTarget.value)} />
              <Button type="submit" loading={busy}>
                Save password
              </Button>
            </Stack>
          </form>
        )}
      </Paper>
    </Center>
  );
}
