import { Button, Group, List, Select, Stack, Text, TextInput } from '@mantine/core';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError } from '../api';

// One staff action at a time per screen: a double tap at a busy entrance must not send it twice.
let inFlight = false;

/**
 * Runs a staff action: refreshes the floor on success, shows errors as a
 * message, and for warnings (e.g. skipping the suggested party) asks
 * "do it anyway?" before retrying with the warnings acknowledged.
 */
export function useRun() {
  const queryClient = useQueryClient();
  return async function run(fn: (acknowledgeWarnings: boolean) => Promise<unknown>, success?: string): Promise<boolean> {
    if (inFlight) return false;
    inFlight = true;
    try {
      return await runOnce(fn, success);
    } finally {
      inFlight = false;
    }
  };

  async function runOnce(fn: (acknowledgeWarnings: boolean) => Promise<unknown>, success?: string): Promise<boolean> {
    try {
      await fn(false);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'NEEDS_CONFIRMATION') {
        const go = await confirmWarnings(err.warnings);
        if (!go) return false;
        try {
          await fn(true);
        } catch (err2) {
          showError(err2);
          return false;
        }
      } else {
        showError(err);
        return false;
      }
    }
    if (success) notifications.show({ message: success, color: 'teal' });
    await queryClient.invalidateQueries({ queryKey: ['floor'] });
    return true;
  }
}

export function showError(err: unknown) {
  const message =
    err instanceof ApiError ? err.message : 'Cannot reach the server. Check the connection and try again.';
  notifications.show({ title: 'Not done', message, color: 'red', autoClose: 7000 });
}

function confirmWarnings(warnings: string[]) {
  return new Promise<boolean>((resolve) => {
    modals.openConfirmModal({
      title: 'Please check',
      children: (
        <List size="sm" spacing={4}>
          {warnings.map((w) => (
            <List.Item key={w}>{w}</List.Item>
          ))}
        </List>
      ),
      labels: { confirm: 'Do it anyway', cancel: 'Go back' },
      confirmProps: { color: 'orange' },
      onConfirm: () => resolve(true),
      onCancel: () => resolve(false),
      onClose: () => resolve(false),
    });
  });
}

function ReasonForm({ options, onDone }: { options: string[]; onDone: (r: string | null) => void }) {
  const [choice, setChoice] = useState<string | null>(options[0] ?? null);
  const [other, setOther] = useState('');
  const reason = choice === 'Other' ? other.trim() : choice;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (reason) onDone(reason);
      }}
    >
      <Stack>
        <Select data={[...options, 'Other']} value={choice} onChange={setChoice} allowDeselect={false} label="Reason" />
        {choice === 'Other' && (
          <TextInput label="Describe" value={other} onChange={(e) => setOther(e.currentTarget.value)} data-autofocus required />
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={() => onDone(null)}>
            Back
          </Button>
          <Button type="submit" disabled={!reason}>
            Continue
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

/** Asks staff for a reason (recorded in the audit log). Resolves null if they go back. */
export function askReason(title: string, options: string[]) {
  return new Promise<string | null>((resolve) => {
    const id = modals.open({
      title,
      onClose: () => resolve(null),
      children: (
        <ReasonForm
          options={options}
          onDone={(r) => {
            resolve(r);
            modals.close(id);
          }}
        />
      ),
    });
  });
}

export function confirmAction(title: string, message: string, confirm: string, color = 'blue') {
  return new Promise<boolean>((resolve) => {
    modals.openConfirmModal({
      title,
      children: <Text size="sm">{message}</Text>,
      labels: { confirm, cancel: 'Go back' },
      confirmProps: { color },
      onConfirm: () => resolve(true),
      onCancel: () => resolve(false),
      onClose: () => resolve(false),
    });
  });
}
