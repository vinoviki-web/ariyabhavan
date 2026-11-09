import { Badge, Group, ScrollArea, Stack, Tabs, Text, UnstyledButton } from '@mantine/core';
import type { FloorView, TokenView } from '../api';
import { describeActivity, people, timeOf } from './format';

function TokenRow({ token, onOpen }: { token: TokenView; onOpen: () => void }) {
  return (
    <UnstyledButton onClick={onOpen} w="100%">
      <Group justify="space-between" wrap="nowrap" p="xs" style={{ borderBottom: '1px solid var(--mantine-color-default-border)' }}>
        <Group gap="sm" wrap="nowrap">
          {token.position !== null && (
            <Text c="dimmed" size="sm" w={22} ta="right">
              {token.position}.
            </Text>
          )}
          <div>
            <Text fw={700}>
              Token {token.number}
              {token.name && (
                <Text span fw={400} c="dimmed" size="sm">
                  {' '}
                  · {token.name}
                </Text>
              )}
            </Text>
            <Text size="sm" c="dimmed">
              {people(token.partySize)}
              {token.partySize <= 3 ? (token.sharing ? ' · shares' : ' · own table') : ''}
              {token.partySize > 6 ? ' · staff seat' : ''}
            </Text>
          </div>
        </Group>
        <Stack gap={2} align="flex-end">
          {token.status === 'WAITING' ? (
            <Text size="sm">{token.waitingMinutes} min</Text>
          ) : (
            <Badge size="sm" variant="light" color={token.status === 'SEATED' ? 'blue' : 'yellow'}>
              {token.status === 'SEATED' ? 'Seated' : token.status === 'ARRIVED' ? 'Arrived' : 'Held'}
            </Badge>
          )}
          {token.arrived && token.status === 'WAITING' && (
            <Badge size="xs" color="teal">
              Here
            </Badge>
          )}
        </Stack>
      </Group>
    </UnstyledButton>
  );
}

export function QueuePanel({ floor, onOpenToken }: { floor: FloorView; onOpenToken: (t: TokenView) => void }) {
  const notSeated = floor.atTables.filter((t) => t.status !== 'SEATED');
  return (
    <Tabs defaultValue="waiting" keepMounted={false}>
      <Tabs.List grow>
        <Tabs.Tab value="waiting">Waiting ({floor.queue.length})</Tabs.Tab>
        <Tabs.Tab value="called">Called ({notSeated.length})</Tabs.Tab>
        <Tabs.Tab value="activity">Activity</Tabs.Tab>
      </Tabs.List>
      <ScrollArea.Autosize mah="calc(100vh - 220px)">
        <Tabs.Panel value="waiting">
          {floor.queue.length === 0 && (
            <Text c="dimmed" p="md" size="sm">
              Nobody is waiting.
            </Text>
          )}
          {floor.queue.map((t) => (
            <TokenRow key={t.id} token={t} onOpen={() => onOpenToken(t)} />
          ))}
        </Tabs.Panel>
        <Tabs.Panel value="called">
          {notSeated.length === 0 && (
            <Text c="dimmed" p="md" size="sm">
              No table is waiting for its party.
            </Text>
          )}
          {notSeated.map((t) => (
            <TokenRow key={t.id} token={t} onOpen={() => onOpenToken(t)} />
          ))}
        </Tabs.Panel>
        <Tabs.Panel value="activity">
          <Stack gap={0}>
            {floor.activity.map((a) => (
              <Text key={a.id} size="sm" p="xs" style={{ borderBottom: '1px solid var(--mantine-color-default-border)' }}>
                <Text span c="dimmed">
                  {timeOf(a.at)}
                </Text>{' '}
                <b>{a.actor ?? 'System'}</b> {describeActivity(a.action, a.details)}
              </Text>
            ))}
          </Stack>
        </Tabs.Panel>
      </ScrollArea.Autosize>
    </Tabs>
  );
}
