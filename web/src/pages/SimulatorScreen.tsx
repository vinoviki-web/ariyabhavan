import {
  Alert,
  Badge,
  Box,
  Button,
  Grid,
  Group,
  Menu,
  Paper,
  ScrollArea,
  Stack,
  Text,
  TextInput,
  Title,
  UnstyledButton,
} from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { io } from 'socket.io-client';
import { api, type WaMessage } from '../api';
import { showError } from '../floor/actions';
import { timeOf } from '../floor/format';

/** WhatsApp-style bubble. Buttons and list rows can be tapped, as on a phone. */
function Bubble({ m, onTap }: { m: WaMessage; onTap: (replyId: string, label: string) => void }) {
  const mine = m.direction === 'IN'; // the customer (us, in the simulator)
  const label = m.body.replyLabel ?? m.body.text ?? '';
  return (
    <Group justify={mine ? 'flex-end' : 'flex-start'} align="flex-start">
      <Stack gap={4} maw="80%">
        <Paper
          px="sm"
          py={6}
          radius="md"
          bg={mine ? 'var(--mantine-color-teal-light)' : 'var(--mantine-color-default-hover)'}
          style={{ whiteSpace: 'pre-wrap' }}
        >
          <Text size="sm">{mine ? label : m.body.text}</Text>
          <Group justify="flex-end" gap={4} mt={2}>
            {m.templateName && (
              <Badge size="xs" color="grape" variant="light">
                template
              </Badge>
            )}
            {m.status === 'SKIPPED' && (
              <Badge size="xs" color="orange" variant="light">
                not sent: outside 24 h
              </Badge>
            )}
            {m.status === 'FAILED' && (
              <Badge size="xs" color="red" variant="light">
                failed
              </Badge>
            )}
            <Text size="10px" c="dimmed">
              {timeOf(m.at)}
            </Text>
          </Group>
        </Paper>
        {!mine && m.body.buttons && (
          <Stack gap={4}>
            {m.body.buttons.map((b) => (
              <Button key={b.id} size="xs" variant="default" fullWidth onClick={() => onTap(b.id, b.title)}>
                {b.title}
              </Button>
            ))}
          </Stack>
        )}
        {!mine && m.body.list && (
          <Menu position="bottom-start" withinPortal>
            <Menu.Target>
              <Button size="xs" variant="default" fullWidth>
                ☰ {m.body.list.button}
              </Button>
            </Menu.Target>
            <Menu.Dropdown>
              {m.body.list.rows.map((r) => (
                <Menu.Item key={r.id} onClick={() => onTap(r.id, r.title)}>
                  <Text size="sm">{r.title}</Text>
                  {r.description && (
                    <Text size="xs" c="dimmed">
                      {r.description}
                    </Text>
                  )}
                </Menu.Item>
              ))}
            </Menu.Dropdown>
          </Menu>
        )}
      </Stack>
    </Group>
  );
}

export function SimulatorScreen() {
  const queryClient = useQueryClient();
  const [phone, setPhone] = useState('9876500001');
  const [name, setName] = useState('Priya');
  const [active, setActive] = useState<{ phone: string; name: string } | null>(null);
  const [draft, setDraft] = useState('');
  const bottom = useRef<HTMLDivElement>(null);

  const conversations = useQuery({ queryKey: ['wa', 'list'], queryFn: api.simConversations });
  const messages = useQuery({
    queryKey: ['wa', 'messages', active?.phone],
    queryFn: () => api.simMessages(active!.phone),
    enabled: !!active,
  });

  useEffect(() => {
    const socket = io({ path: '/socket.io', transports: ['websocket'] });
    socket.on('wa:message', () => queryClient.invalidateQueries({ queryKey: ['wa'] }));
    return () => {
      socket.close();
    };
  }, [queryClient]);

  useEffect(() => {
    // Braces matter: newer browsers return a Promise from scrollIntoView, which React would treat as a cleanup function.
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [messages.data]);

  const send = async (input: { text?: string; replyId?: string; replyLabel?: string }) => {
    if (!active) return;
    try {
      await api.simSend({ phone: active.phone, profileName: active.name, ...input });
      await queryClient.invalidateQueries({ queryKey: ['wa'] });
    } catch (err) {
      showError(err);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    void send({ text });
  };

  return (
    <Grid gap="md">
      <Grid.Col span={{ base: 12, md: 4 }}>
        <Stack>
          <Alert color="blue" variant="light" title="WhatsApp simulator">
            Chat as a customer to test the bot. Nothing is sent to real WhatsApp. Messages appear here exactly as customers will see
            them.
          </Alert>
          <Paper withBorder p="sm">
            <Stack gap="xs">
              <Text fw={600} size="sm">
                Chat as a customer
              </Text>
              <TextInput label="Mobile" value={phone} onChange={(e) => setPhone(e.currentTarget.value)} />
              <TextInput label="WhatsApp name" value={name} onChange={(e) => setName(e.currentTarget.value)} />
              <Button onClick={() => setActive({ phone, name })} disabled={!/\d{10}/.test(phone.replace(/\D/g, ''))}>
                Open chat
              </Button>
            </Stack>
          </Paper>
          <Stack gap={0}>
            {conversations.data?.conversations.map((c) => (
              <UnstyledButton
                key={c.phone}
                onClick={() => setActive({ phone: c.phone.replace('+91', ''), name: c.name ?? '' })}
                p="xs"
                style={{ borderBottom: '1px solid var(--mantine-color-default-border)' }}
              >
                <Text size="sm" fw={600}>
                  {c.name ?? 'Unknown'}
                </Text>
                <Text size="xs" c="dimmed">
                  {c.phone} · {timeOf(c.lastAt)}
                </Text>
              </UnstyledButton>
            ))}
          </Stack>
        </Stack>
      </Grid.Col>
      <Grid.Col span={{ base: 12, md: 8 }}>
        {!active ? (
          <Text c="dimmed">Open a chat to start.</Text>
        ) : (
          <Paper withBorder radius="md" style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 120px)' }}>
            <Group p="sm" style={{ borderBottom: '1px solid var(--mantine-color-default-border)' }}>
              <Title order={5}>Arya Bhavan (bot)</Title>
              <Text size="sm" c="dimmed">
                chatting as {active.name || 'customer'} · +91 {active.phone.replace(/\D/g, '').slice(-10)}
              </Text>
            </Group>
            <ScrollArea style={{ flex: 1 }} p="sm">
              <Stack gap="sm">
                {messages.data?.messages.length === 0 && (
                  <Text c="dimmed" size="sm" ta="center">
                    Say "Hi" to start.
                  </Text>
                )}
                {messages.data?.messages.map((m) => (
                  <Bubble key={m.id} m={m} onTap={(replyId, label) => void send({ replyId, replyLabel: label })} />
                ))}
                <Box ref={bottom} />
              </Stack>
            </ScrollArea>
            <form onSubmit={submit}>
              <Group p="sm" gap="xs" style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}>
                <TextInput
                  style={{ flex: 1 }}
                  placeholder="Type a message (e.g. Hi, REGISTER, STATUS)"
                  value={draft}
                  onChange={(e) => setDraft(e.currentTarget.value)}
                />
                <Button type="submit">Send</Button>
              </Group>
            </form>
          </Paper>
        )}
      </Grid.Col>
    </Grid>
  );
}
