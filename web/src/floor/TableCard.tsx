import { Badge, Box, Group, Paper, Stack, Text, UnstyledButton } from '@mantine/core';
import type { SeatView, TableView } from '../api';
import { STATE_STYLE } from './format';

function seatColor(seat: SeatView) {
  if (seat.status === 'HELD') return STATE_STYLE.SEAT_HELD.color;
  if (seat.status === 'OCCUPIED') return STATE_STYLE.SEAT_OCCUPIED.color;
  if (seat.status === 'SHARING_PENDING') return STATE_STYLE.SHARING_PENDING.color;
  return STATE_STYLE.FREE.color;
}

function SeatBox({ seat, label, tall, whole = false }: { seat: SeatView; label: string; tall: boolean; whole?: boolean }) {
  const color = seatColor(seat);
  const filled = seat.status === 'HELD' || seat.status === 'OCCUPIED';
  return (
    <Box
      // A whole-table box spans both sides: two side boxes plus the 3px gap between them.
      h={(tall ? 34 : 28) * (whole ? 2 : 1) + (whole ? 3 : 0)}
      bg={filled ? `var(--mantine-color-${color}-light)` : undefined}
      style={{
        borderRadius: 6,
        border: `1px ${seat.status === 'SHARING_PENDING' ? 'dashed' : 'solid'} var(--mantine-color-${color}-${filled ? 'outline' : 'light-color'})`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text size="xs" fw={seat.token ? 700 : 400} c={filled ? undefined : 'dimmed'}>
        {seat.token ? `#${seat.token.number}` : seat.status === 'SHARING_PENDING' ? `${label} · open` : label}
      </Text>
    </Box>
  );
}

/** One table on the floor: side A on top, side B below (a whole-table party fills both). */
export function TableCard({ table, onOpen, highlight }: { table: TableView; onOpen: () => void; highlight: boolean }) {
  const blocked = table.status === 'LOCKED' || table.status === 'INACTIVE';
  const tall = table.capacity === 6;
  const wholeSeat = table.whole;
  return (
    <UnstyledButton onClick={onOpen} aria-label={`Table ${table.number}, ${STATE_STYLE[table.status].label}`}>
      <Paper
        withBorder
        p={6}
        style={{
          borderColor: highlight ? 'var(--mantine-color-teal-filled)' : undefined,
          borderWidth: highlight ? 2 : undefined,
          opacity: blocked ? 0.55 : 1,
        }}
      >
        <Group justify="space-between" gap={4} mb={4} wrap="nowrap">
          <Text fw={700} size="sm">
            {table.number}
          </Text>
          <Text size="10px" c="dimmed">
            {table.capacity}
          </Text>
        </Group>
        {wholeSeat ? (
          <SeatBox seat={wholeSeat} label="" tall={tall} whole />
        ) : table.status === 'OCCUPIED' ? (
          <SeatBox seat={{ status: 'OCCUPIED', token: null, needsRelease: false, allocationId: null }} label="In use" tall={tall} whole />
        ) : (
          <Stack gap={3}>
            <SeatBox seat={table.sides.A} label="A" tall={tall} />
            <SeatBox seat={table.sides.B} label="B" tall={tall} />
          </Stack>
        )}
        {(table.status === 'LOCKED' || table.status === 'RESERVED' || table.needsRelease) && (
          <Badge
            size="xs"
            mt={4}
            fullWidth
            color={table.needsRelease ? 'red' : STATE_STYLE[table.status].color}
            variant="light"
          >
            {table.needsRelease ? 'Release' : table.status === 'RESERVED' ? `Big #${table.heldFor?.number}` : 'Locked'}
          </Badge>
        )}
      </Paper>
    </UnstyledButton>
  );
}
