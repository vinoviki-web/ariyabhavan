import { Alert, AppShell, Badge, Button, Group, Loader, Paper, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { api, type RestaurantTable, type User } from '../api';

function TableCard({ table }: { table: RestaurantTable }) {
  return (
    <Paper withBorder p={6} opacity={table.active ? 1 : 0.4}>
      <Group justify="space-between" mb={4}>
        <Text fw={700}>{table.number}</Text>
        <Text size="xs" c="dimmed">
          {table.capacity} seats
        </Text>
      </Group>
      {/* Side A on top, side B below — states arrive in Phase 2. */}
      <Stack gap={4}>
        {(['A', 'B'] as const).map((side) => (
          <Paper key={side} bg="var(--mantine-color-default-hover)" p={4} radius="sm">
            <Text size="xs" ta="center">
              {side} · {table.seatsPerSide}
            </Text>
          </Paper>
        ))}
      </Stack>
      {table.locked && (
        <Badge color="gray" size="xs" mt={4} fullWidth>
          Locked
        </Badge>
      )}
    </Paper>
  );
}

export function FloorPage({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  const tables = useQuery({ queryKey: ['tables'], queryFn: async () => (await api.tables()).tables });

  const four = tables.data?.filter((t) => t.capacity === 4) ?? [];
  const six = tables.data?.filter((t) => t.capacity === 6) ?? [];

  return (
    <AppShell header={{ height: 56 }} padding="md">
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between">
          <Title order={4}>Arya Bhavan Queue</Title>
          <Group gap="sm">
            <Text size="sm">
              {user.name} <Badge variant="light">{user.role === 'ADMIN' ? 'Admin' : 'Staff'}</Badge>
            </Text>
            <Button variant="default" size="xs" onClick={onSignOut}>
              Sign out
            </Button>
          </Group>
        </Group>
      </AppShell.Header>
      <AppShell.Main>
        {tables.isPending && <Loader />}
        {tables.isError && <Alert color="red">Could not load the tables.</Alert>}
        {tables.data && (
          <Stack>
            <Title order={5}>4-seat tables (2 + 2)</Title>
            <SimpleGrid cols={{ base: 5, md: 10 }}>
              {four.map((t) => <TableCard key={t.id} table={t} />)}
            </SimpleGrid>
            <Title order={5}>6-seat tables (3 + 3)</Title>
            <SimpleGrid cols={{ base: 5, md: 10 }}>
              {six.map((t) => <TableCard key={t.id} table={t} />)}
            </SimpleGrid>
            <Text size="sm" c="dimmed">
              {tables.data.length} tables · {tables.data.reduce((s, t) => s + t.capacity, 0)} seats. Queue and
              allocation arrive in Phase 2.
            </Text>
          </Stack>
        )}
      </AppShell.Main>
    </AppShell>
  );
}
