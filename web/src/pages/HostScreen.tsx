import {
  Alert,
  AppShell,
  Badge,
  Box,
  Button,
  Drawer,
  Grid,
  Group,
  Loader,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import { useState } from 'react';
import type { FloorView, TokenView, User } from '../api';
import { STATE_STYLE } from '../floor/format';
import { QueuePanel } from '../floor/QueuePanel';
import { RequestsPanel } from '../floor/RequestsPanel';
import { SuggestionCard } from '../floor/SuggestionCard';
import { TableCard } from '../floor/TableCard';
import { TablePanel } from '../floor/TablePanel';
import { TokenPanel } from '../floor/TokenPanel';
import { useFloor } from '../floor/useFloor';
import { WalkInModal } from '../floor/WalkInModal';

type Panel = { kind: 'table'; id: number } | { kind: 'token'; id: string } | null;

function findToken(floor: FloorView, id: string): TokenView | undefined {
  return (
    floor.queue.find((t) => t.id === id) ??
    floor.atTables.find((t) => t.id === id) ??
    floor.tables.flatMap((t) => [t.whole?.token, t.sides.A.token, t.sides.B.token, t.heldFor]).find((t) => t?.id === id) ??
    undefined
  );
}

function Legend() {
  const items = ['AVAILABLE', 'SHARING_PENDING', 'HELD', 'OCCUPIED', 'RESERVED', 'LOCKED'] as const;
  return (
    <Group gap="md">
      {items.map((k) => (
        <Group key={k} gap={4}>
          <Box
            w={12}
            h={12}
            style={{
              borderRadius: 3,
              background: k === 'AVAILABLE' || k === 'SHARING_PENDING' ? undefined : `var(--mantine-color-${STATE_STYLE[k].color}-light)`,
              border: `1px ${k === 'SHARING_PENDING' ? 'dashed' : 'solid'} var(--mantine-color-${STATE_STYLE[k].color}-outline)`,
            }}
          />
          <Text size="xs" c="dimmed">
            {STATE_STYLE[k].label}
          </Text>
        </Group>
      ))}
    </Group>
  );
}

/** At-a-glance numbers for the whole floor (Q45). */
function Overview({ floor }: { floor: FloorView }) {
  const seats = (t: FloorView['tables'][number]) => (t.whole ? [t.whole] : [t.sides.A, t.sides.B]);
  const tablesWith = (status: 'HELD' | 'OCCUPIED') =>
    floor.tables.filter((t) => seats(t).some((s) => s.status === status) || (status === 'OCCUPIED' && t.status === 'OCCUPIED')).length;
  const count = (s: string) => floor.tables.filter((t) => t.status === s).length;
  const items = [
    ['Waiting', floor.queue.length],
    ['Free tables', count('AVAILABLE')],
    ['Tables held', tablesWith('HELD')],
    ['Tables with diners', tablesWith('OCCUPIED')],
    ['Shared', count('SHARED')],
    ['Open for a sharer', count('SHARING_PENDING')],
    ['Locked / big-group hold', count('LOCKED') + count('RESERVED')],
    ['Requests', floor.changeRequests.length],
  ] as const;
  return (
    <Group gap="lg" mb="xs" wrap="wrap">
      {items.map(([label, n]) => (
        <Text key={label} size="sm">
          <Text span c="dimmed">
            {label}
          </Text>{' '}
          <b>{n}</b>
        </Text>
      ))}
    </Group>
  );
}

export function HostScreen({
  user,
  onSignOut,
  onOpenSimulator,
  onOpenAdmin,
  onOpenPaper,
}: {
  user: User;
  onSignOut: () => void;
  onOpenSimulator: () => void;
  onOpenAdmin: () => void;
  onOpenPaper: () => void;
}) {
  const { floor, connected } = useFloor();
  const [panel, setPanel] = useState<Panel>(null);
  const [walkIn, setWalkIn] = useState(false);
  const [allSuggestions, setAllSuggestions] = useState(false);
  const data = floor.data;

  const suggestedTables = new Set(data?.suggestions.map((s) => s.tableId));
  const openTable = data && panel?.kind === 'table' ? data.tables.find((t) => t.id === panel.id) : undefined;
  const openToken = data && panel?.kind === 'token' ? findToken(data, panel.id) : undefined;
  const close = () => setPanel(null);

  return (
    <AppShell header={{ height: 56 }} padding="sm">
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between" wrap="nowrap">
          <Group gap="sm" wrap="nowrap">
            <Title order={4}>Arya Bhavan Queue</Title>
            {data && !data.sharingEnabled && (
              <Badge color="gray" variant="light">
                Sharing off
              </Badge>
            )}
            {!connected && (
              <Badge color="red" variant="filled">
                Offline — use paper
              </Badge>
            )}
          </Group>
          <Group gap="sm" wrap="nowrap">
            <Button size="sm" onClick={() => setWalkIn(true)}>
              + Walk-in
            </Button>
            {data?.whatsappMode !== 'meta' && (
              <Button size="sm" variant="default" onClick={onOpenSimulator} visibleFrom="sm">
                WhatsApp simulator
              </Button>
            )}
            <Button size="sm" variant="default" onClick={onOpenPaper} visibleFrom="sm">
              Paper tokens
            </Button>
            {user.role === 'ADMIN' && (
              <Button size="sm" variant="default" onClick={onOpenAdmin}>
                Admin
              </Button>
            )}
            <Text size="sm" visibleFrom="sm">
              {user.name}
            </Text>
            <Button variant="default" size="xs" onClick={onSignOut}>
              Sign out
            </Button>
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Main>
        {floor.isPending && <Loader />}
        {floor.isError && <Alert color="red">Could not load the floor. Check the connection.</Alert>}
        {!connected && (
          <Alert color="red" mb="sm" title="Connection lost — switch to the paper sheet">
            The screen shows the floor as it was at{' '}
            {floor.dataUpdatedAt ? new Date(floor.dataUpdatedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—'} and
            cannot save changes. Write new customers on the printed paper sheet (P-01, P-02…). When the connection is back, enter
            them under "Paper tokens". WhatsApp stops giving new tokens after 3 minutes without staff screens.
          </Alert>
        )}
        {data?.operatingMode === 'EMERGENCY' && (
          <Alert color="red" variant="filled" mb="sm" title="Emergency closure">
            No new tokens. WhatsApp customers have been told. Tokens and tables are kept as they were; handle them at the entrance.
          </Alert>
        )}
        {data?.operatingMode === 'CLOSED' && (
          <Alert color="orange" mb="sm">
            The queue is closed to new tokens. Customers already waiting are still served.
          </Alert>
        )}
        {data && <Overview floor={data} />}
        {data && (
          <Grid gap="md">
            <Grid.Col span={{ base: 12, md: 7, lg: 8 }}>
              <Stack gap="md">
                <RequestsPanel requests={data.changeRequests} />
                <div>
                  <Text fw={700} mb={6}>
                    Suggested next {data.suggestions.length > 0 ? `(${data.suggestions.length})` : ''}
                  </Text>
                  {data.suggestions.length === 0 ? (
                    <Text c="dimmed" size="sm">
                      No suggestion right now: either nobody is waiting or no free table fits the waiting parties.
                    </Text>
                  ) : (
                    <SimpleGrid cols={{ base: 1, lg: 2 }} spacing={6}>
                      {(allSuggestions ? data.suggestions : data.suggestions.slice(0, 4)).map((s) => (
                        <SuggestionCard key={`${s.tableId}-${s.kind === 'PAIR' ? s.parties[0]?.tokenId : s.tokenId}`} suggestion={s} floor={data} />
                      ))}
                    </SimpleGrid>
                  )}
                  {data.suggestions.length > 4 && (
                    <Button variant="subtle" size="xs" mt={4} onClick={() => setAllSuggestions(!allSuggestions)}>
                      {allSuggestions ? 'Show fewer' : `Show ${data.suggestions.length - 4} more`}
                    </Button>
                  )}
                </div>
                <div>
                  <Group justify="space-between" mb={6}>
                    <Text fw={700}>Floor</Text>
                    <Legend />
                  </Group>
                  <Text size="xs" c="dimmed" mb={4}>
                    4-seaters (side A on top, side B below)
                  </Text>
                  <SimpleGrid cols={{ base: 5, sm: 10 }} spacing={6}>
                    {data.tables
                      .filter((t) => t.capacity === 4)
                      .map((t) => (
                        <TableCard key={t.id} table={t} highlight={suggestedTables.has(t.id)} onOpen={() => setPanel({ kind: 'table', id: t.id })} />
                      ))}
                  </SimpleGrid>
                  <Text size="xs" c="dimmed" mt="sm" mb={4}>
                    6-seaters
                  </Text>
                  <SimpleGrid cols={{ base: 5, sm: 10 }} spacing={6}>
                    {data.tables
                      .filter((t) => t.capacity === 6)
                      .map((t) => (
                        <TableCard key={t.id} table={t} highlight={suggestedTables.has(t.id)} onOpen={() => setPanel({ kind: 'table', id: t.id })} />
                      ))}
                  </SimpleGrid>
                </div>
              </Stack>
            </Grid.Col>
            <Grid.Col span={{ base: 12, md: 5, lg: 4 }}>
              <QueuePanel floor={data} onOpenToken={(t) => setPanel({ kind: 'token', id: t.id })} />
            </Grid.Col>
          </Grid>
        )}
      </AppShell.Main>

      <Drawer opened={!!(openTable || openToken)} onClose={close} position="right" size="md" title=" ">
        {data && openTable && (
          <TablePanel table={openTable} floor={data} user={user} onDone={close} onOpenToken={(t) => setPanel({ kind: 'token', id: t.id })} />
        )}
        {data && openToken && <TokenPanel key={openToken.id + openToken.status} token={openToken} floor={data} onDone={close} />}
      </Drawer>
      <WalkInModal opened={walkIn} onClose={() => setWalkIn(false)} />
    </AppShell>
  );
}
