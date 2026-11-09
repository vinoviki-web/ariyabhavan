import { Button, Group, Paper, Stack, Text } from '@mantine/core';
import { api, type FloorView, type Suggestion } from '../api';
import { askReason, useRun } from './actions';
import { people, seatLabel } from './format';

const REJECT_REASONS = ['Table not ready', 'Customer not here yet', 'Customer asked for another table', 'Accessibility / special need'];

/** One suggestion as a compact row: who → where, with Confirm and Skip. */
export function SuggestionCard({ suggestion, floor }: { suggestion: Suggestion; floor: FloorView }) {
  const run = useRun();
  const tokenById = new Map(floor.queue.map((t) => [t.id, t]));
  const parties =
    suggestion.kind === 'PAIR'
      ? suggestion.parties.map((p) => ({ ...p, token: tokenById.get(p.tokenId) }))
      : [{ tokenId: suggestion.tokenId, tokenNumber: suggestion.tokenNumber, placement: suggestion.placement, token: tokenById.get(suggestion.tokenId) }];

  const confirm = () =>
    run(
      (ack) =>
        api.allocate(
          parties.map((p) => ({ tokenId: p.tokenId, placements: [{ tableId: suggestion.tableId, placement: p.placement }] })),
          { acknowledgeWarnings: ack, fromSuggestion: true },
        ),
      `Table ${suggestion.tableNumber} held for token ${parties.map((p) => p.tokenNumber).join(' and ')}`,
    );

  const reject = async () => {
    const reason = await askReason(`Skip this suggestion for table ${suggestion.tableNumber}?`, REJECT_REASONS);
    if (!reason) return;
    await run(() => api.rejectSuggestion(parties.map((p) => p.tokenId), suggestion.tableId, reason));
  };

  return (
    <Paper withBorder px="sm" py={8} radius="md">
      <Group justify="space-between" wrap="nowrap" gap="sm">
        <Stack gap={2} style={{ minWidth: 0 }}>
          {parties.map((p) => (
            <Text key={p.tokenId} size="sm">
              <b>Token {p.tokenNumber}</b>
              {p.token && (
                <Text span c="dimmed" size="sm">
                  {' '}
                  {people(p.token.partySize)} · {p.token.waitingMinutes}m{p.token.arrived ? ' · here' : ''}
                </Text>
              )}{' '}
              <Text span fw={700} c="teal">
                → {seatLabel(suggestion.tableNumber, p.placement)}
              </Text>
            </Text>
          ))}
          {suggestion.kind === 'PAIR' && (
            <Text size="xs" c="dimmed">
              Both agreed to share
            </Text>
          )}
        </Stack>
        <Group gap={6} wrap="nowrap">
          <Button onClick={confirm} size="sm">
            Confirm
          </Button>
          <Button onClick={reject} size="sm" variant="default" px="sm">
            Skip
          </Button>
        </Group>
      </Group>
    </Paper>
  );
}
