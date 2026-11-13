import { notifications } from '@mantine/notifications';
import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ApiError } from '../api';
import { confirmWarnings } from '../ui/dialog';
import { AlertIcon, CheckIcon } from '../ui/icons';

export { askReason, confirmAction } from '../ui/dialog';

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
    if (success) toastDone(success);
    await queryClient.invalidateQueries({ queryKey: ['floor'] });
    return true;
  }
}

/** The short green message at the bottom of the screen after an action. */
export function toastDone(message: ReactNode) {
  notifications.show({
    message,
    icon: <CheckIcon size={18} />,
    withCloseButton: false,
    autoClose: 4000,
    classNames: { root: 'ab-toast ab-toast--ok', icon: 'ab-toast__icon', description: 'ab-toast__text' },
  });
}

/** A message that needs attention (white card with a red edge). `autoClose: false` keeps it until closed. */
export function toastProblem(title: string, message: ReactNode, autoClose: number | false = 7000) {
  notifications.show({
    title,
    message,
    icon: <AlertIcon size={18} />,
    autoClose,
    withCloseButton: autoClose === false,
    classNames: {
      root: 'ab-toast ab-toast--bad',
      icon: 'ab-toast__icon',
      title: 'ab-toast__title',
      description: 'ab-toast__text',
      closeButton: 'ab-toast__close',
    },
  });
}

export function showError(err: unknown) {
  const message = err instanceof ApiError ? err.message : 'Cannot reach the server. Check the connection and try again.';
  toastProblem('Not done', message);
}
