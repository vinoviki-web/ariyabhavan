import { Button, Code, Group, NumberInput, Select, Stack, Table, Text } from '@mantine/core';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api';
import { describeActivity } from '../floor/format';

const ACTIONS = [
  'TOKEN_REGISTERED', 'TOKEN_REGISTERED_WHATSAPP', 'TOKEN_REGISTERED_OFFLINE', 'SUGGESTION_CONFIRMED', 'SUGGESTION_REJECTED',
  'TABLE_ALLOCATED', 'TOKEN_ARRIVED', 'TOKEN_SEATED', 'ALLOCATION_RELEASED', 'TOKEN_CANCELLED', 'TOKEN_CANCELLED_BY_CUSTOMER',
  'PARTY_CHANGED', 'TOKEN_MOVED', 'TABLE_AVAILABLE', 'TABLE_OCCUPIED_MANUALLY', 'TABLE_LOCKED', 'TABLE_UNLOCKED',
  'TABLE_HELD_FOR_GROUP', 'TABLE_HOLD_RELEASED', 'ORPHAN_RELEASED', 'CHANGE_REQUEST_APPROVED', 'CHANGE_REQUEST_DECLINED',
  'STAFF_CREATED', 'STAFF_UPDATED', 'STAFF_PASSWORD_RESET', 'SETTINGS_CHANGED', 'QUEUE_OPENED', 'QUEUE_CLOSED',
  'EMERGENCY_STARTED', 'EMERGENCY_ENDED', 'TABLE_ADDED', 'TABLE_ACTIVATED', 'TABLE_DEACTIVATED', 'DAY_CLOSED',
  'LOGIN', 'LOGIN_FAILED', 'LOGOUT', 'PASSWORD_CHANGED', 'PASSWORD_RESET_REQUESTED', 'PASSWORD_RESET_COMPLETED',
  'WHATSAPP_CONSENT_RECORDED', 'WHATSAPP_TEST_SENT', 'WHATSAPP_DELIVERY_CHANGED',
];

/** Complete audit log (Q47): who did what, when, and why. Newest first. */
export function AuditTab() {
  const [action, setAction] = useState<string | null>(null);
  const [tokenNumber, setTokenNumber] = useState<number | string>('');
  const [actorId, setActorId] = useState<string | null>(null);
  const staff = useQuery({ queryKey: ['admin', 'staff'], queryFn: async () => (await api.staff()).staff });

  const filter = { action: action ?? undefined, tokenNumber: tokenNumber === '' ? undefined : Number(tokenNumber), actorId: actorId ?? undefined };
  const log = useInfiniteQuery({
    queryKey: ['admin', 'audit', filter],
    queryFn: ({ pageParam }) => api.audit({ ...filter, before: pageParam }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => (last.more ? last.events.at(-1)?.id : undefined),
  });
  const events = log.data?.pages.flatMap((p) => p.events) ?? [];

  return (
    <Stack>
      <Group align="flex-end">
        <Select label="Action" placeholder="All" data={ACTIONS} value={action} onChange={setAction} clearable searchable w={260} />
        <Select
          label="Staff member"
          placeholder="Everyone"
          data={staff.data?.map((s) => ({ value: s.id, label: s.name })) ?? []}
          value={actorId}
          onChange={setActorId}
          clearable
          w={200}
        />
        <NumberInput label="Token number" value={tokenNumber} onChange={setTokenNumber} min={1} w={140} />
      </Group>
      <Table striped>
        <Table.Thead>
          <Table.Tr>
            <Table.Th w={170}>When</Table.Th>
            <Table.Th w={140}>Who</Table.Th>
            <Table.Th>What</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {events.map((e) => (
            <Table.Tr key={e.id}>
              <Table.Td>
                <Text size="sm">{new Date(e.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</Text>
              </Table.Td>
              <Table.Td>
                <Text size="sm">{e.actor ?? 'System / customer'}</Text>
              </Table.Td>
              <Table.Td>
                <Text size="sm">{describeActivity(e.action, e.details)}</Text>
                <Code fz={10} c="dimmed" bg="transparent">
                  {e.action}
                </Code>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      {events.length === 0 && !log.isPending && (
        <Text c="dimmed" size="sm">
          Nothing matches.
        </Text>
      )}
      {log.hasNextPage && (
        <Button variant="default" w="fit-content" onClick={() => log.fetchNextPage()} loading={log.isFetchingNextPage}>
          Load older
        </Button>
      )}
    </Stack>
  );
}
