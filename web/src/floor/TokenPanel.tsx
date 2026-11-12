import { Badge, Button, Divider, Group, NumberInput, Select, Stack, Switch, Text, Title } from '@mantine/core';
import { useState } from 'react';
import { api, type FloorView, type TokenView } from '../api';
import { askReason, confirmAction, useRun } from './actions';
import { people, seatLabel } from './format';
import { SeatPicker } from './SeatPicker';

const CANCEL_REASONS = ['Customer did not come', 'Customer left', 'Customer asked to cancel', 'Duplicate entry'];
const RELEASE_REASONS = ['Wrong table chosen', 'Customer wants a different table', 'Table not ready'];
const CHANGE_REASONS = ['Customer asked', 'More people arrived', 'Fewer people arrived'];

const STATUS_LABEL: Record<string, string> = {
  WAITING: 'Waiting',
  HELD: 'Table held',
  ARRIVED: 'Arrived',
  SEATED: 'Seated',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

/** Where a token is sitting (or held), from the floor. */
function seatsOf(floor: FloorView, tokenId: string) {
  const out: string[] = [];
  for (const t of floor.tables) {
    if (t.whole?.token?.id === tokenId) out.push(seatLabel(t.number, 'WHOLE'));
    for (const side of ['A', 'B'] as const) if (!t.whole && t.sides[side].token?.id === tokenId) out.push(seatLabel(t.number, side));
  }
  return out;
}

export function TokenPanel({ token, floor, onDone }: { token: TokenView; floor: FloorView; onDone: () => void }) {
  const run = useRun();
  const [mode, setMode] = useState<'none' | 'allocate' | 'move' | 'change' | 'hold'>('none');
  const [size, setSize] = useState(token.partySize);
  const [sharing, setSharing] = useState(token.sharing);
  const [holdTable, setHoldTable] = useState<string | null>(null);
  const seats = seatsOf(floor, token.id);
  const allocated = ['HELD', 'ARRIVED', 'SEATED'].includes(token.status);

  const act = async (fn: (ack: boolean) => Promise<unknown>, success: string) => {
    if (await run(fn, success)) onDone();
  };
  const withReason = async (title: string, options: string[], fn: (reason: string) => Promise<unknown>, success: string) => {
    const reason = await askReason(title, options);
    if (reason) await act(() => fn(reason), success);
  };

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={3}>Token {token.number}</Title>
        <Badge size="lg" variant="light">
          {STATUS_LABEL[token.status]}
        </Badge>
      </Group>
      <Stack gap={2}>
        <Text>
          {people(token.partySize)}
          {token.partySize <= 3 ? (token.sharing ? ' · agrees to share' : ' · wants own table') : ''}
        </Text>
        {token.name && <Text>{token.name}</Text>}
        <Text c="dimmed" size="sm">
          {token.phone} · {token.source === 'WHATSAPP' ? 'WhatsApp' : token.source === 'OFFLINE' ? `Paper ${token.paperRef ?? ''}` : 'Walk-in'}
        </Text>
        {token.position && (
          <Text size="sm">
            Position {token.position} · waiting {token.waitingMinutes} min{token.arrived ? ' · at the entrance' : ''}
          </Text>
        )}
        {seats.length > 0 && <Text size="sm">At: {seats.join(' + ')}</Text>}
      </Stack>

      <Divider />
      <Stack gap="xs">
        {(token.status === 'WAITING' || token.status === 'HELD') && !token.arrived && (
          <Button variant="light" onClick={() => act(() => api.arrive(token.id), `Token ${token.number} marked arrived`)}>
            Mark arrived
          </Button>
        )}
        {(token.status === 'HELD' || token.status === 'ARRIVED') && (
          <Button onClick={() => act(() => api.seat(token.id), `Token ${token.number} seated`)}>Seat now</Button>
        )}
        {token.status === 'SEATED' && (
          <Button
            onClick={async () => {
              const ok = await confirmAction(
                `Token ${token.number} finished dining?`,
                `Frees ${seats.join(' + ') || 'their seats'} and marks token ${token.number} completed. Another group at the same table stays seated.`,
                'Yes, they have left',
              );
              if (ok) await act(() => api.completeDining(token.id), `Token ${token.number} completed`);
            }}
          >
            Complete dining
          </Button>
        )}
        {token.status === 'WAITING' && (
          <Button variant="light" onClick={() => setMode(mode === 'allocate' ? 'none' : 'allocate')}>
            Give a table…
          </Button>
        )}
        {mode === 'allocate' && (
          <SeatPicker
            floor={floor}
            token={token}
            submitLabel="Hold this table"
            onSubmit={(placements) =>
              act((ack) => api.allocate([{ tokenId: token.id, placements }], { acknowledgeWarnings: ack }), `Table held for token ${token.number}`)
            }
          />
        )}
        {token.status === 'WAITING' && token.partySize > 6 && (
          <Button variant="light" color="grape" onClick={() => setMode(mode === 'hold' ? 'none' : 'hold')}>
            Hold a table for this group…
          </Button>
        )}
        {mode === 'hold' && (
          <Group align="flex-end">
            <Select
              label="Free table to hold"
              data={floor.tables.filter((t) => t.status === 'AVAILABLE').map((t) => ({ value: String(t.id), label: `Table ${t.number} (${t.capacity})` }))}
              value={holdTable}
              onChange={setHoldTable}
              style={{ flex: 1 }}
            />
            <Button
              color="grape"
              disabled={!holdTable}
              onClick={() => act(() => api.hold(Number(holdTable), token.id), `Table held for token ${token.number}`)}
            >
              Hold
            </Button>
          </Group>
        )}
        {allocated && (
          <Button variant="light" onClick={() => setMode(mode === 'move' ? 'none' : 'move')}>
            Move to another table…
          </Button>
        )}
        {mode === 'move' && (
          <SeatPicker
            floor={floor}
            token={token}
            ignoreOwn
            allowChanges
            submitLabel="Move here"
            onSubmit={async (placements, changes) => {
              const reason = await askReason(`Why move token ${token.number}?`, [...RELEASE_REASONS, ...CHANGE_REASONS]);
              if (reason) await act((ack) => api.move(token.id, placements, changes, reason, ack), `Token ${token.number} moved`);
            }}
          />
        )}
        {token.status !== 'COMPLETED' && token.status !== 'CANCELLED' && (
          <Button variant="light" onClick={() => setMode(mode === 'change' ? 'none' : 'change')}>
            Change people / sharing…
          </Button>
        )}
        {mode === 'change' && (
          <Stack gap="xs">
            <Group grow align="flex-end">
              <NumberInput label="People" min={1} max={30} value={size} onChange={(v) => setSize(Number(v) || 1)} />
              <Switch label="Agrees to share" checked={size <= 3 && sharing} disabled={size > 3} onChange={(e) => setSharing(e.currentTarget.checked)} mb={8} />
            </Group>
            <Button
              onClick={() =>
                withReason(`Change token ${token.number}?`, CHANGE_REASONS, (reason) =>
                  api.changeParty(token.id, { partySize: size, sharing: size <= 3 && sharing }, reason),
                  `Token ${token.number} updated`,
                )
              }
            >
              Save change
            </Button>
          </Stack>
        )}
        {(token.status === 'HELD' || token.status === 'ARRIVED') && (
          <Button
            variant="default"
            onClick={() =>
              withReason(`Put token ${token.number} back in the queue?`, RELEASE_REASONS, (r) => api.release(token.id, r), `Token ${token.number} back in the queue`)
            }
          >
            Back to queue (keeps place)
          </Button>
        )}
        {(token.status === 'WAITING' || token.status === 'HELD' || token.status === 'ARRIVED') && (
          <Button
            color="red"
            variant="light"
            onClick={() => withReason(`Cancel token ${token.number}?`, CANCEL_REASONS, (r) => api.cancel(token.id, r), `Token ${token.number} cancelled`)}
          >
            Cancel token…
          </Button>
        )}
      </Stack>
    </Stack>
  );
}
