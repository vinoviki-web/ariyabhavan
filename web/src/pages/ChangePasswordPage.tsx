import { Alert, Button, Center, Paper, PasswordInput, Stack, Text, Title } from '@mantine/core';
import { useState, type FormEvent } from 'react';
import { api, ApiError, type User } from '../api';

const messages: Record<string, string> = {
  WRONG_CURRENT_PASSWORD: 'The current password is wrong.',
  SAME_PASSWORD: 'Choose a password different from the current one.',
  INVALID_INPUT: 'The new password must be at least 8 characters.',
};

export function ChangePasswordPage({ user, onDone }: { user: User; onDone: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (next !== confirm) return setError('The two new passwords do not match.');
    setBusy(true);
    setError(null);
    try {
      await api.changePassword(current, next);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? (messages[err.code] ?? 'Could not change the password.') : 'Cannot reach the server.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Center h="100vh" p="md">
      <Paper withBorder shadow="sm" p="xl" w="100%" maw={380}>
        <form onSubmit={submit}>
          <Stack>
            <div>
              <Title order={3}>Set a new password</Title>
              <Text c="dimmed" size="sm">
                Welcome, {user.name}. Please replace the temporary password before continuing.
              </Text>
            </div>
            {error && <Alert color="red">{error}</Alert>}
            <PasswordInput label="Current password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.currentTarget.value)} />
            <PasswordInput label="New password" description="At least 8 characters" autoComplete="new-password" required minLength={8} value={next} onChange={(e) => setNext(e.currentTarget.value)} />
            <PasswordInput label="Repeat new password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.currentTarget.value)} />
            <Button type="submit" loading={busy}>
              Save password
            </Button>
          </Stack>
        </form>
      </Paper>
    </Center>
  );
}
