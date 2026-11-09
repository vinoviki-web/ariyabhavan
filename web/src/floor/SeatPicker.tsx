import { Button, Group, MultiSelect, NumberInput, Select, Stack, Switch, Text } from '@mantine/core';
import { useMemo, useState } from 'react';
import type { FloorView, Placement, PlacementInput, TokenView } from '../api';

type Option = { value: string; label: string };

/** Seats that could fit this party right now. The server re-checks everything. */
export function seatOptions(floor: FloorView, token: Pick<TokenView, 'id' | 'partySize' | 'sharing'>, ignoreOwn = false): Option[] {
  const options: Option[] = [];
  for (const t of floor.tables) {
    const own = (s: { token: { id: string } | null }) => ignoreOwn && s.token?.id === token.id;
    const wholeFree =
      (t.status === 'AVAILABLE' || (t.status === 'RESERVED' && t.heldFor?.id === token.id)) ||
      (ignoreOwn && t.whole && own(t.whole));
    if (wholeFree && (t.capacity >= token.partySize || token.partySize > 6)) {
      options.push({ value: `${t.id}:WHOLE`, label: `Table ${t.number} (${t.capacity} seats)` });
    }
    if (token.sharing && token.partySize <= t.capacity / 2 && !t.whole && t.status !== 'LOCKED' && t.status !== 'RESERVED' && t.status !== 'OCCUPIED') {
      for (const side of ['A', 'B'] as const) {
        const seat = t.sides[side];
        if (seat.status === 'FREE' || seat.status === 'SHARING_PENDING' || own(seat)) {
          const next = seat.status === 'SHARING_PENDING' ? ' next to a sharer' : '';
          options.push({ value: `${t.id}:${side}`, label: `Table ${t.number}, side ${side}${next}` });
        }
      }
    }
  }
  return options;
}

const toPlacement = (v: string): PlacementInput => {
  const [tableId, placement] = v.split(':');
  return { tableId: Number(tableId), placement: placement as Placement };
};

/**
 * Picks a table (or side) for a party. Groups of 7+ may pick several whole tables.
 * With `allowChanges`, staff can also correct party size / sharing at the same time.
 */
export function SeatPicker({
  floor,
  token,
  submitLabel,
  ignoreOwn = false,
  allowChanges = false,
  onSubmit,
}: {
  floor: FloorView;
  token: TokenView;
  submitLabel: string;
  ignoreOwn?: boolean;
  allowChanges?: boolean;
  onSubmit: (placements: PlacementInput[], changes: { partySize?: number; sharing?: boolean }) => void;
}) {
  const [size, setSize] = useState(token.partySize);
  const [sharing, setSharing] = useState(token.sharing);
  const effective = { ...token, partySize: size, sharing: size <= 3 && sharing };
  const options = useMemo(() => seatOptions(floor, effective, ignoreOwn), [floor, effective.partySize, effective.sharing, ignoreOwn]);
  const big = size > 6;
  const [one, setOne] = useState<string | null>(null);
  const [many, setMany] = useState<string[]>([]);
  const chosen = big ? many : one ? [one] : [];

  const changes: { partySize?: number; sharing?: boolean } = {};
  if (size !== token.partySize) changes.partySize = size;
  if (effective.sharing !== token.sharing) changes.sharing = effective.sharing;

  return (
    <Stack gap="sm">
      {allowChanges && (
        <Group grow align="flex-end">
          <NumberInput label="People" min={1} max={30} value={size} onChange={(v) => setSize(Number(v) || 1)} />
          <Switch
            label="Agrees to share"
            checked={size <= 3 && sharing}
            disabled={size > 3}
            onChange={(e) => setSharing(e.currentTarget.checked)}
            mb={8}
          />
        </Group>
      )}
      {options.length === 0 ? (
        <Text size="sm" c="dimmed">
          No free table fits this party right now.
        </Text>
      ) : big ? (
        <MultiSelect label="Tables to join" data={options.filter((o) => o.value.endsWith(':WHOLE'))} value={many} onChange={setMany} />
      ) : (
        <Select label="Table" data={options} value={one} onChange={setOne} searchable placeholder="Choose a table" />
      )}
      <Button disabled={chosen.length === 0} onClick={() => onSubmit(chosen.map(toPlacement), changes)}>
        {submitLabel}
      </Button>
    </Stack>
  );
}
