import { Alert, Badge, Button, Divider, Group, Paper, Stack, Switch, Text, TextInput, Title } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { askReason, confirmAction, useRun } from '../floor/actions';
import { ConnectionsPanel } from './ConnectionsPanel';

const MODE_LABEL = {
  OPEN: { label: 'Open — taking new tokens', color: 'teal' },
  CLOSED: { label: 'Queue closed — no new tokens', color: 'orange' },
  EMERGENCY: { label: 'Emergency closure', color: 'red' },
} as const;

export function RestaurantTab() {
  const run = useRun();
  const settings = useQuery({ queryKey: ['admin', 'settings'], queryFn: async () => (await api.settings()).settings });
  const s = settings.data;
  const [name, setName] = useState('');
  const [open, setOpen] = useState('');
  const [close, setClose] = useState('');
  useEffect(() => {
    if (s) {
      setName(s.restaurantName);
      setOpen(s.openingHours.open);
      setClose(s.openingHours.close);
    }
  }, [s]);
  const refresh = () => settings.refetch();
  if (!s) return null;

  return (
    <Stack maw={640}>
      <Paper withBorder p="md">
        <Stack>
          <Group justify="space-between">
            <Title order={5}>Queue</Title>
            <Badge size="lg" variant="light" color={MODE_LABEL[s.operatingMode].color}>
              {MODE_LABEL[s.operatingMode].label}
            </Badge>
          </Group>
          {s.operatingMode === 'EMERGENCY' ? (
            <>
              <Alert color="red">
                No new tokens are being taken. Existing tokens and tables are kept as they were. Check the queue and floor, then reopen.
              </Alert>
              <Button
                color="teal"
                onClick={async () => {
                  if (await confirmAction('Reopen the restaurant?', 'New registrations will start again. The existing queue is unchanged.', 'Reopen'))
                    if (await run(() => api.reopen(), 'Restaurant reopened')) refresh();
                }}
              >
                Reopen restaurant
              </Button>
            </>
          ) : (
            <>
              <Text size="sm" c="dimmed">
                Closing the queue stops new tokens (WhatsApp and walk-in). People already waiting stay until they are served or
                cancelled.
              </Text>
              <Group>
                {s.operatingMode === 'OPEN' ? (
                  <Button variant="light" color="orange" onClick={async () => (await run(() => api.closeQueue(), 'Queue closed for new tokens')) && refresh()}>
                    Close queue to new tokens
                  </Button>
                ) : (
                  <Button variant="light" color="teal" onClick={async () => (await run(() => api.openQueue(), 'Queue open')) && refresh()}>
                    Open queue
                  </Button>
                )}
                <Button
                  color="red"
                  onClick={async () => {
                    const reason = await askReason('Start emergency closure?', ['Power cut', 'Kitchen problem', 'Safety issue', 'Staff shortage']);
                    if (!reason) return;
                    let notified = 0;
                    if (
                      await run(async () => {
                        notified = (await api.startEmergency(reason)).notified;
                      })
                    ) {
                      refresh();
                      notifications.show({
                        title: 'Emergency closure is on',
                        message: `${notified} WhatsApp customer(s) were told. Tokens and tables are unchanged; handle them at the entrance.`,
                        color: 'red',
                        autoClose: false,
                      });
                    }
                  }}
                >
                  Emergency closure…
                </Button>
              </Group>
            </>
          )}
        </Stack>
      </Paper>

      <Paper withBorder p="md">
        <Stack>
          <Title order={5}>Restaurant</Title>
          <TextInput label="Name" value={name} onChange={(e) => setName(e.currentTarget.value)} />
          <Group grow>
            <TextInput label="Opens (HH:MM)" value={open} onChange={(e) => setOpen(e.currentTarget.value)} />
            <TextInput label="Closes (HH:MM)" value={close} onChange={(e) => setClose(e.currentTarget.value)} />
          </Group>
          <Text size="xs" c="dimmed">
            Outside these hours WhatsApp does not give new tokens; STATUS and CANCEL still work.
          </Text>
          <Group justify="flex-end">
            <Button onClick={async () => (await run(() => api.updateSettings({ restaurantName: name, openingHours: { open, close } }), 'Saved')) && refresh()}>
              Save
            </Button>
          </Group>
          <Divider />
          <Switch
            label="Table sharing"
            description="When off, every party gets a table of its own and the sharing question is not asked."
            checked={s.sharingEnabled}
            onChange={async (e) => {
              const on = e.currentTarget.checked;
              if (await run(() => api.updateSettings({ sharingEnabled: on }), on ? 'Sharing switched on' : 'Sharing switched off')) refresh();
            }}
          />
        </Stack>
      </Paper>
      <ConnectionsPanel />
    </Stack>
  );
}
