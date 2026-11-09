import { Alert, Button, Group, List, Paper, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { api, type DaySummary } from '../api';
import { confirmAction, useRun } from '../floor/actions';

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <Paper withBorder p="sm">
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text fw={700} size="xl">
        {value}
      </Text>
    </Paper>
  );
}

function Summary({ s }: { s: DaySummary }) {
  return (
    <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="xs">
      <Stat label="Tokens" value={s.tokens} />
      <Stat label="Served (parties)" value={s.completed} />
      <Stat label="People served" value={s.peopleServed} />
      <Stat label="Cancelled" value={s.cancelled} />
      <Stat label="WhatsApp" value={s.whatsapp} />
      <Stat label="Walk-in" value={s.walkIn} />
      <Stat label="Paper (offline)" value={s.offline} />
    </SimpleGrid>
  );
}

/** End of day (Q61): resolve what's still active, then close; tomorrow starts again at token 1. */
export function DayTab() {
  const run = useRun();
  const day = useQuery({ queryKey: ['admin', 'day'], queryFn: () => api.day() });
  const d = day.data;
  if (!d) return null;

  return (
    <Stack maw={720}>
      <Title order={5}>Business day {d.date}</Title>
      <Summary s={d.summary} />
      {d.closed ? (
        <Alert color="teal">This day was closed at {new Date(d.closed.closedAt).toLocaleTimeString('en-IN')}.</Alert>
      ) : d.unresolved.length > 0 ? (
        <Alert color="orange" title={`${d.unresolved.length} token(s) still active`}>
          <Text size="sm" mb={6}>
            Resolve these on the host screen first (seat and free their table, or cancel them):
          </Text>
          <List size="sm">
            {d.unresolved.map((t) => (
              <List.Item key={t.id}>
                Token {t.number} · {t.partySize} people · {t.status.toLowerCase()}
                {t.businessDate !== d.date ? ` (from ${t.businessDate})` : ''}
              </List.Item>
            ))}
          </List>
        </Alert>
      ) : (
        <Group>
          <Button
            onClick={async () => {
              if (!(await confirmAction(`Close ${d.date}?`, 'The day is recorded with the numbers above. Tomorrow starts again at token 1.', 'Close the day'))) return;
              if (await run(() => api.closeDay(d.date), `${d.date} closed`)) day.refetch();
            }}
          >
            Close the day
          </Button>
        </Group>
      )}
      <Button variant="subtle" w="fit-content" onClick={() => day.refetch()}>
        Refresh
      </Button>
    </Stack>
  );
}
