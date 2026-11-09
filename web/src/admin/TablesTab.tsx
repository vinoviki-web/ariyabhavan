import { Badge, Button, Group, NumberInput, SegmentedControl, SimpleGrid, Paper, Stack, Text } from '@mantine/core';
import { useState } from 'react';
import { api } from '../api';
import { useRun } from '../floor/actions';
import { STATE_STYLE } from '../floor/format';
import { useFloor } from '../floor/useFloor';

/** Table inventory (Q47): add tables, take them out of use and back. */
export function TablesTab() {
  const run = useRun();
  const { floor } = useFloor();
  const [number, setNumber] = useState<number | string>('');
  const [capacity, setCapacity] = useState<'4' | '6'>('4');
  const tables = floor.data?.tables ?? [];
  const seats = tables.filter((t) => t.status !== 'INACTIVE').reduce((s, t) => s + t.capacity, 0);

  return (
    <Stack>
      <Text size="sm" c="dimmed">
        {tables.length} tables, {seats} seats in use. A table can only be taken out of use when it is empty. Tables are never deleted, so
        their history stays in reports.
      </Text>
      <Paper withBorder p="sm" maw={520}>
        <Group align="flex-end">
          <NumberInput label="New table number" min={1} max={999} value={number} onChange={setNumber} w={160} />
          <SegmentedControl data={[{ value: '4', label: '4 seats' }, { value: '6', label: '6 seats' }]} value={capacity} onChange={(v) => setCapacity(v as '4' | '6')} />
          <Button
            disabled={!number}
            onClick={async () => {
              if (await run(() => api.addTable(Number(number), Number(capacity) as 4 | 6), `Table ${number} added`)) setNumber('');
            }}
          >
            Add table
          </Button>
        </Group>
      </Paper>
      <SimpleGrid cols={{ base: 2, sm: 4, md: 6 }} spacing="xs">
        {tables.map((t) => {
          const inactive = t.status === 'INACTIVE';
          return (
            <Paper key={t.id} withBorder p="xs" opacity={inactive ? 0.6 : 1}>
              <Group justify="space-between" mb={6}>
                <Text fw={700}>Table {t.number}</Text>
                <Text size="xs" c="dimmed">
                  {t.capacity} seats
                </Text>
              </Group>
              <Badge size="sm" variant="light" color={STATE_STYLE[t.status].color} mb={6}>
                {STATE_STYLE[t.status].label}
              </Badge>
              <Button
                size="xs"
                fullWidth
                variant={inactive ? 'light' : 'default'}
                onClick={() => run(() => api.setTableActive(t.id, inactive), inactive ? `Table ${t.number} back in use` : `Table ${t.number} out of use`)}
              >
                {inactive ? 'Put back in use' : 'Take out of use'}
              </Button>
            </Paper>
          );
        })}
      </SimpleGrid>
    </Stack>
  );
}
