import { Button, Group, Paper, Stack, Text } from '@mantine/core';
import { api, type ChangeRequest } from '../api';
import { askReason, useRun } from './actions';
import { people } from './format';

const DECLINE_REASONS = ['No table for the new size soon', 'Kitchen closing soon', 'Please speak to staff'];

/** Customers' WhatsApp requests to change party size or sharing, waiting for staff (Q20, Q21). */
export function RequestsPanel({ requests }: { requests: ChangeRequest[] }) {
  const run = useRun();
  if (requests.length === 0) return null;
  return (
    <div>
      <Text fw={700} mb={6}>
        WhatsApp requests ({requests.length})
      </Text>
      <Stack gap={6}>
        {requests.map((r) => (
          <Paper key={r.id} withBorder px="sm" py={8} radius="md" style={{ borderColor: 'var(--mantine-color-orange-outline)' }}>
            <Group justify="space-between" wrap="nowrap">
              <Text size="sm">
                <b>Token {r.token.number}</b> wants{' '}
                <b>
                  {people(r.partySize)}
                  {r.partySize <= 3 ? (r.sharing ? ', sharing' : ', own table') : ''}
                </b>
                <Text span c="dimmed" size="sm">
                  {' '}
                  (now {people(r.token.partySize)}
                  {r.token.partySize <= 3 ? (r.token.sharing ? ', sharing' : ', own table') : ''})
                </Text>
              </Text>
              <Group gap={6} wrap="nowrap">
                <Button size="xs" onClick={() => run(() => api.approveRequest(r.id), `Token ${r.token.number} updated`)}>
                  Approve
                </Button>
                <Button
                  size="xs"
                  variant="default"
                  onClick={async () => {
                    const reason = await askReason(`Decline token ${r.token.number}'s request?`, DECLINE_REASONS);
                    if (reason) await run(() => api.declineRequest(r.id, reason), 'Request declined');
                  }}
                >
                  Decline
                </Button>
              </Group>
            </Group>
          </Paper>
        ))}
      </Stack>
    </div>
  );
}
