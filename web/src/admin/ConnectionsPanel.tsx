import { Badge, Button, Group, Paper, Stack, Text, TextInput, Title } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api';
import { useRun } from '../floor/actions';

/** Which WhatsApp and email setup is active, with test buttons (Phase 7), and backup health (Phase 8). */
export function ConnectionsPanel() {
  const run = useRun();
  const conn = useQuery({ queryKey: ['admin', 'connections'], queryFn: api.connections });
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const c = conn.data;
  if (!c) return null;
  // The nightly backup runs at 23:45; allow for one missed night before warning.
  const backupFresh = !!c.lastBackupAt && Date.now() - new Date(c.lastBackupAt).getTime() < 36 * 60 * 60 * 1000;

  return (
    <Paper withBorder p="md">
      <Stack>
        <Title order={5}>Connections</Title>
        <Group justify="space-between">
          <Text size="sm">WhatsApp</Text>
          <Badge variant="light" color={c.whatsapp === 'meta' ? 'teal' : 'gray'}>
            {c.whatsapp === 'meta' ? `Real WhatsApp (Meta ${c.graphVersion})` : 'Simulator only — nothing is sent'}
          </Badge>
        </Group>
        <Group align="flex-end">
          <TextInput label="Send a test WhatsApp to" placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.currentTarget.value)} style={{ flex: 1 }} />
          <Button variant="default" disabled={!phone} onClick={() => run(() => api.testWhatsApp(phone), 'Test message sent — check the phone')}>
            Send test
          </Button>
        </Group>
        {c.whatsapp === 'meta' && (
          <Text size="xs" c="dimmed">
            Sends Meta's ready-made "hello_world" template. With Meta's test number, the phone must be on the test recipient list.
          </Text>
        )}
        <Group justify="space-between" mt="sm">
          <Text size="sm">Email (password resets)</Text>
          <Badge variant="light" color={c.mail === 'smtp' ? 'teal' : 'gray'}>
            {c.mail === 'smtp' ? 'Real email (SMTP)' : 'Development — shown on the Dev email tab'}
          </Badge>
        </Group>
        <Group align="flex-end">
          <TextInput label="Send a test email to" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.currentTarget.value)} style={{ flex: 1 }} />
          <Button variant="default" disabled={!email} onClick={() => run(() => api.testMail(email), 'Test email sent')}>
            Send test
          </Button>
        </Group>
        <Text size="xs" c="dimmed">
          Password-reset links point to {c.appUrl}
        </Text>
        <Group justify="space-between" mt="sm">
          <Text size="sm">Last database backup</Text>
          <Badge variant="light" color={backupFresh ? 'teal' : 'red'}>
            {c.lastBackupAt ? new Date(c.lastBackupAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'No backup yet'}
          </Badge>
        </Group>
        {!backupFresh && (
          <Text size="xs" c="red">
            No backup in the last 36 hours. Check that the Mac was on overnight, or run: npm run pilot -- backup
          </Text>
        )}
      </Stack>
    </Paper>
  );
}
