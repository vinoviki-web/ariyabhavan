import { Badge, Button, Divider, Group, Stack, Text, Title, UnstyledButton } from '@mantine/core';
import { api, type FloorView, type SeatView, type TableView, type TokenView, type User } from '../api';
import { askReason, confirmAction, useRun } from './actions';
import { STATE_STYLE, tokenLine } from './format';

const LOCK_REASONS = ['Broken / needs repair', 'Reserved by management', 'Staff use', 'Cleaning'];

export function TablePanel({
  table,
  floor,
  user,
  onOpenToken,
  onDone,
}: {
  table: TableView;
  floor: FloorView;
  user: User;
  onOpenToken: (t: TokenView) => void;
  onDone: () => void;
}) {
  const run = useRun();
  const act = async (fn: () => Promise<unknown>, success: string) => {
    if (await run(fn, success)) onDone();
  };

  const seats: { label: string; seat: SeatView }[] = table.whole
    ? [{ label: 'Whole table', seat: table.whole }]
    : [
        { label: 'Side A', seat: table.sides.A },
        { label: 'Side B', seat: table.sides.B },
      ];
  const parties = seats.filter((s) => s.seat.token);
  const hasHeld = parties.some((p) => p.seat.status === 'HELD' && !p.seat.needsRelease);
  const empty = table.status === 'AVAILABLE';

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={3}>Table {table.number}</Title>
        <Badge size="lg" variant="light" color={STATE_STYLE[table.status].color}>
          {STATE_STYLE[table.status].label}
        </Badge>
      </Group>
      <Text c="dimmed" size="sm">
        {table.capacity}-seater · {table.capacity / 2} seats per side
      </Text>

      {table.status === 'OCCUPIED' && !table.whole && <Text>Occupied by staff without a token.</Text>}
      {table.heldFor && (
        <Text>
          Held for big group: <b>token {table.heldFor.number}</b> ({table.heldFor.partySize} people)
        </Text>
      )}
      {parties.map(({ label, seat }) => (
        <UnstyledButton key={label} onClick={() => seat.token && onOpenToken(seat.token)}>
          <Group justify="space-between" p="xs" style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: 8 }}>
            <div>
              <Text size="xs" c="dimmed">
                {label}
              </Text>
              <Text fw={600}>{tokenLine(seat.token!)}</Text>
            </div>
            <Badge color={seat.needsRelease ? 'red' : seat.status === 'HELD' ? 'yellow' : 'blue'} variant="light">
              {seat.needsRelease ? 'Cancelled' : seat.token!.status === 'ARRIVED' ? 'Arrived' : seat.status === 'HELD' ? 'Held' : 'Seated'}
            </Badge>
          </Group>
        </UnstyledButton>
      ))}
      {!table.whole && table.status === 'SHARING_PENDING' && (
        <Text size="sm" c="dimmed">
          The other side is open for a group that agreed to share.
        </Text>
      )}

      <Divider />
      <Stack gap="xs">
        {parties
          .filter((p) => p.seat.needsRelease && p.seat.allocationId)
          .map((p) => (
            <Button key={p.seat.allocationId} color="red" onClick={() => act(() => api.releaseOrphan(p.seat.allocationId!), `${p.label} released`)}>
              Release {p.label.toLowerCase()} (token {p.seat.token?.number} cancelled)
            </Button>
          ))}
        {(parties.length > 0 || table.status === 'OCCUPIED') && (
          <Button
            disabled={hasHeld}
            onClick={async () => {
              const ok = await confirmAction(
                `Mark table ${table.number} available?`,
                'Everyone at this table has left. All parties here will be marked completed.',
                'Yes, everyone has left',
              );
              if (ok) await act(() => api.markAvailable(table.id), `Table ${table.number} is free`);
            }}
          >
            Everyone left — mark available
          </Button>
        )}
        {hasHeld && (
          <Text size="xs" c="dimmed">
            A party is still held here. Seat, move or cancel them first.
          </Text>
        )}
        {empty && (
          <>
            <Button variant="light" onClick={() => act(() => api.occupy(table.id), `Table ${table.number} marked occupied`)}>
              Occupy without a token
            </Button>
            <Button
              variant="default"
              onClick={async () => {
                const reason = await askReason(`Lock table ${table.number}?`, LOCK_REASONS);
                if (reason) await act(() => api.lock(table.id, reason), `Table ${table.number} locked`);
              }}
            >
              Lock table…
            </Button>
          </>
        )}
        {table.status === 'RESERVED' && (
          <Button variant="default" onClick={() => act(() => api.releaseHold(table.id), `Hold on table ${table.number} released`)}>
            Release big-group hold
          </Button>
        )}
        {table.status === 'LOCKED' &&
          (user.role === 'ADMIN' ? (
            <Button onClick={() => act(() => api.unlock(table.id), `Table ${table.number} unlocked`)}>Unlock table</Button>
          ) : (
            <Text size="sm" c="dimmed">
              Only an admin can unlock this table.
            </Text>
          ))}
      </Stack>
      {floor.sharingEnabled === false && (
        <Text size="xs" c="dimmed">
          Sharing is switched off.
        </Text>
      )}
    </Stack>
  );
}
