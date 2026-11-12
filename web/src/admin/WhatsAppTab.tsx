import { Alert, Badge, Button, Group, Paper, SegmentedControl, Stack, Table, TagsInput, Text, Title } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api, type DeliveryPolicy, type WaLogEntry } from '../api';
import { confirmAction, useRun } from '../floor/actions';
import { timeOf } from '../floor/format';

const TEMPLATE_COLOR: Record<string, string> = { APPROVED: 'teal', PENDING: 'yellow', REJECTED: 'red', NOT_CREATED: 'gray' };
const LANGUAGE: Record<string, string> = { en: 'English', ta: 'Tamil' };

/** "+91 98765 43210" */
const showPhone = (p: string) => (p.startsWith('+91') && p.length === 13 ? `+91 ${p.slice(3, 8)} ${p.slice(8)}` : p);

/** What happened to a message, in plain words. */
function outcome(m: WaLogEntry): { label: string; color: string } {
  if (m.direction === 'IN') return { label: 'received', color: 'gray' };
  if (m.status === 'SKIPPED') {
    if (m.error === 'NOT_ON_TEST_LIST') return { label: 'held: test mode', color: 'orange' };
    if (m.error === 'OUT_OF_DATE') return { label: 'not sent: out of date', color: 'gray' };
    return { label: 'not sent: no consent / 24 h passed', color: 'gray' };
  }
  if (m.status === 'FAILED' && m.retryAt) return { label: `failed: trying again at ${timeOf(m.retryAt)}`, color: 'yellow' };
  if (m.status === 'FAILED' || m.deliveryStatus === 'failed') return { label: 'failed', color: 'red' };
  if (m.status === 'PENDING') return { label: 'waiting', color: 'yellow' };
  if (m.deliveryStatus === 'read') return { label: 'read', color: 'teal' };
  if (m.deliveryStatus === 'delivered') return { label: 'delivered', color: 'teal' };
  return { label: 'sent', color: 'blue' };
}

/** Real WhatsApp: connection, who may receive automatic messages, template approvals, and every message (Phase 8). */
export function WhatsAppTab() {
  const overview = useQuery({ queryKey: ['admin', 'whatsapp'], queryFn: api.whatsappOverview });
  const o = overview.data;
  if (overview.isLoading) return <Text c="dimmed">Checking WhatsApp…</Text>;
  if (!o) return <Alert color="red">Could not load WhatsApp settings.</Alert>;

  return (
    <Stack>
      <RegistrationPanel />

      <Paper withBorder p="md">
        <Stack gap="xs">
          <Group justify="space-between">
            <Title order={5}>Connection</Title>
            <Button size="xs" variant="default" onClick={() => overview.refetch()} loading={overview.isFetching}>
              Check again
            </Button>
          </Group>
          {o.mode === 'simulator' ? (
            <Text size="sm">
              <Badge variant="light" color="gray" mr="xs">Simulator</Badge>
              Nothing is sent to real phones. Real WhatsApp is switched on with WHATSAPP_MODE=meta in the settings file.
            </Text>
          ) : o.account?.ok ? (
            <Text size="sm">
              <Badge variant="light" color="teal" mr="xs">Connected</Badge>
              Sending from <b>{o.account.phoneNumber ?? '?'}</b> ({o.account.name ?? 'no display name'})
              {o.account.quality ? ` · quality ${o.account.quality.toLowerCase()}` : ''}
            </Text>
          ) : (
            <Alert color="red" title="WhatsApp is not working">
              {o.account?.ok === false ? o.account.error : 'Unknown problem'}
            </Alert>
          )}
        </Stack>
      </Paper>

      <DeliveryPanel policy={o.policy} realWhatsApp={o.mode === 'meta'} />

      {o.templates && (
        <Paper withBorder p="md">
          <Stack gap="xs">
            <Title order={5}>Message templates</Title>
            <Text size="xs" c="dimmed">
              Needed for walk-ins and for messages sent more than 24 hours after the customer last wrote. Meta must approve each one.
            </Text>
            {o.templates.ok ? (
              <Table>
                <Table.Tbody>
                  {o.templates.list.map((t) => (
                    <Table.Tr key={`${t.name}-${t.language}`}>
                      <Table.Td>
                        <Text size="sm" ff="monospace">{t.name}</Text>
                      </Table.Td>
                      <Table.Td>{LANGUAGE[t.language] ?? t.language}</Table.Td>
                      <Table.Td>
                        <Badge variant="light" color={TEMPLATE_COLOR[t.status] ?? 'gray'}>
                          {t.status === 'NOT_CREATED' ? 'not created yet' : t.status.toLowerCase()}
                        </Badge>
                        {t.rejectedReason && t.rejectedReason !== 'NONE' && (
                          <Text size="xs" c="red">{t.rejectedReason}</Text>
                        )}
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            ) : (
              <Text size="sm" c="dimmed">{o.templates.error}</Text>
            )}
          </Stack>
        </Paper>
      )}

      <MessageLog />
    </Stack>
  );
}

/**
 * Can WhatsApp customers get a token right now? If not, why, and what to do (Q56, Q66).
 * Only the host screen, paper entry and Admin → Tables count as staff screens; this page does not.
 */
function RegistrationPanel() {
  const q = useQuery({ queryKey: ['admin', 'whatsapp', 'registration'], queryFn: api.whatsappRegistration, refetchInterval: 15_000 });
  const r = q.data;
  const screens = r ? `Staff screens online: ${r.screensOnline}` : '';
  return (
    <Paper withBorder p="md">
      <Stack gap="xs">
        <Group justify="space-between">
          <Title order={5}>WhatsApp registration</Title>
          {r && (
            <Badge variant="light" color={r.open ? 'teal' : r.reason === 'NO_STAFF_SCREEN' ? 'orange' : r.reason === 'EMERGENCY' ? 'red' : 'gray'}>
              {r.open ? 'Open' : r.reason === 'NO_STAFF_SCREEN' ? 'Paused' : 'Closed'}
            </Badge>
          )}
        </Group>
        {!r ? (
          <Text size="sm" c="dimmed">{q.isLoading ? 'Checking…' : 'Could not check.'}</Text>
        ) : r.open ? (
          <Text size="sm">Customers can get a token on WhatsApp. {screens}.</Text>
        ) : r.reason === 'NO_STAFF_SCREEN' ? (
          <Alert color="orange" title="Paused: no staff screen is open">
            No host screen has been open{r.pausedSince ? ` since ${timeOf(r.pausedSince)}` : ''}, so after {r.graceMinutes} minutes WhatsApp
            stopped giving tokens. Customers are told to register at the entrance. Open the host screen on a tablet and keep it open: WhatsApp
            registration starts again at once. (This Admin page does not count as a staff screen.)
          </Alert>
        ) : r.reason === 'OUTSIDE_HOURS' ? (
          <Text size="sm">Closed: outside opening hours ({r.hours.open}–{r.hours.close}). STATUS and CANCEL still work. {screens}.</Text>
        ) : r.reason === 'EMERGENCY' ? (
          <Alert color="red" title="Closed: emergency">No new tokens until an admin reopens the restaurant in Admin → Restaurant.</Alert>
        ) : (
          <Text size="sm">Closed: the queue is closed for new tokens (reopen it in Admin → Restaurant). STATUS and CANCEL still work. {screens}.</Text>
        )}
      </Stack>
    </Paper>
  );
}

function DeliveryPanel({ policy, realWhatsApp }: { policy: DeliveryPolicy; realWhatsApp: boolean }) {
  const run = useRun();
  const client = useQueryClient();
  const [mode, setMode] = useState(policy.mode);
  const [numbers, setNumbers] = useState(policy.testRecipients.map(showPhone));
  useEffect(() => {
    setMode(policy.mode);
    setNumbers(policy.testRecipients.map(showPhone));
  }, [policy]);

  const save = async () => {
    if (mode === 'LIVE' && policy.mode !== 'LIVE') {
      const ok = await confirmAction(
        'Send automatic messages to all customers?',
        'Only switch to live when: the restaurant’s own WhatsApp number is connected, the templates are approved, and staff ask every walk-in before ticking WhatsApp updates.',
        'Yes, go live',
        'red',
      );
      if (!ok) return;
    }
    if (await run(() => api.setWhatsAppDelivery({ mode, testRecipients: numbers }), mode === 'LIVE' ? 'Live: all customers' : 'Test mode saved')) {
      await client.invalidateQueries({ queryKey: ['admin', 'whatsapp'] });
    }
  };

  return (
    <Paper withBorder p="md">
      <Stack gap="sm">
        <Group justify="space-between">
          <Title order={5}>Who gets automatic messages</Title>
          <Badge variant="filled" color={policy.mode === 'LIVE' ? 'red' : 'orange'}>
            {policy.mode === 'LIVE' ? 'Live: all customers' : 'Test mode'}
          </Badge>
        </Group>
        {!realWhatsApp && <Text size="xs" c="dimmed">Applies once real WhatsApp is switched on. The simulator is never limited.</Text>}
        <SegmentedControl
          value={mode}
          onChange={(v) => setMode(v as DeliveryPolicy['mode'])}
          data={[
            { value: 'TEST', label: 'Test: only the numbers below' },
            { value: 'LIVE', label: 'Live: all customers' },
          ]}
        />
        <TagsInput
          label="Test numbers"
          description="Your own WhatsApp, and up to 4 more. With Meta's test number, also add each one to the recipient list in the Meta app."
          placeholder="98765 43210, then Enter"
          value={numbers}
          onChange={setNumbers}
          maxTags={20}
          disabled={mode === 'LIVE'}
          clearable
        />
        <Group justify="flex-end">
          <Button onClick={save} color={mode === 'LIVE' && policy.mode !== 'LIVE' ? 'red' : undefined}>
            Save
          </Button>
        </Group>
      </Stack>
    </Paper>
  );
}

function MessageLog() {
  const log = useQuery({ queryKey: ['admin', 'whatsapp', 'messages'], queryFn: api.whatsappMessages, refetchInterval: 10_000 });
  const messages = log.data?.messages ?? [];
  return (
    <Paper withBorder p="md">
      <Stack gap="xs">
        <Group justify="space-between">
          <Title order={5}>Messages (newest first)</Title>
          <Text size="xs" c="dimmed">Updates every 10 seconds</Text>
        </Group>
        {log.isLoading ? (
          <Text size="sm" c="dimmed">Loading…</Text>
        ) : messages.length === 0 ? (
          <Text size="sm" c="dimmed">No messages yet.</Text>
        ) : (
          <Table.ScrollContainer minWidth={640}>
            <Table verticalSpacing={4}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Time</Table.Th>
                  <Table.Th>Phone</Table.Th>
                  <Table.Th />
                  <Table.Th>Message</Table.Th>
                  <Table.Th>Result</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {messages.map((m) => {
                  const r = outcome(m);
                  return (
                    <Table.Tr key={m.id}>
                      <Table.Td>
                        <Text size="xs">{timeOf(m.at)}</Text>
                      </Table.Td>
                      <Table.Td>
                        <Text size="xs">{showPhone(m.phone)}</Text>
                      </Table.Td>
                      <Table.Td>
                        <Text size="xs" c="dimmed">{m.direction === 'IN' ? '← in' : 'out →'}</Text>
                      </Table.Td>
                      <Table.Td maw={360}>
                        <Text size="xs" lineClamp={2}>{m.text}</Text>
                        {m.templateName && <Badge size="xs" variant="outline">template: {m.templateName}</Badge>}
                      </Table.Td>
                      <Table.Td>
                        <Badge size="sm" variant="light" color={r.color}>{r.label}</Badge>
                        {m.error && !['NOT_ON_TEST_LIST', 'NO_SERVICE_WINDOW', 'OUT_OF_DATE'].includes(m.error) && (
                          <Text size="xs" c="red" maw={260}>{m.error}</Text>
                        )}
                      </Table.Td>
                    </Table.Tr>
                  );
                })}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        )}
      </Stack>
    </Paper>
  );
}
