import { useEffect, useRef, useState } from 'react';
import type { User } from '../api';
import { AlertBanner, type AlertKind } from '../ui/AlertBanner';
import type { useFloor } from './useFloor';

const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });

/** Remembers when the live connection dropped, to show "Back online" with the gap once it returns. */
function useOutage(connected: boolean) {
  const since = useRef<number | null>(null);
  const [back, setBack] = useState<{ from: number; to: number } | null>(null);
  useEffect(() => {
    if (!connected && since.current === null) since.current = Date.now();
    if (connected && since.current !== null) {
      setBack({ from: since.current, to: Date.now() });
      since.current = null;
    }
  }, [connected]);
  return { back, dismiss: () => setBack(null) };
}

/**
 * What every host page (Dashboard, Queue) shows around its content: the alert banners
 * (offline, back online, emergency, queue closed) and whether Walk-in is available.
 * Same situations as the old host screen; it reads the page's own useFloor result.
 */
export function useHostChrome({ floor, connected }: ReturnType<typeof useFloor>, user: User, phone: boolean, compact = phone) {
  const outage = useOutage(connected);
  const mode = floor.data?.operatingMode;
  // The server refuses new tokens in these states anyway; the button just says so first.
  const walkOff = !connected || mode === 'CLOSED' || mode === 'EMERGENCY';
  const walkTitle = !connected
    ? 'Offline: use the paper sheet'
    : mode === 'CLOSED'
      ? 'The queue is closed to new tokens'
      : mode === 'EMERGENCY'
        ? 'Emergency closure: no new tokens'
        : 'Register a walk-in';
  const alerts: AlertKind[] = !connected
    ? ['offline']
    : [...(outage.back ? (['back'] as const) : []), ...(mode === 'EMERGENCY' ? (['emergency'] as const) : mode === 'CLOSED' ? (['closed'] as const) : [])];

  const alertBanners = alerts.map((k) => (
    <div key={k} className="ab-keep">
      <AlertBanner
        kind={k}
        compact={compact}
        isAdmin={user.role === 'ADMIN' && !phone}
        frozenAt={floor.dataUpdatedAt ? clock(floor.dataUpdatedAt) : undefined}
        lostFrom={outage.back ? clock(outage.back.from) : undefined}
        lostTo={outage.back ? clock(outage.back.to) : undefined}
        onRetry={() => void floor.refetch()}
        onDismiss={outage.dismiss}
      />
    </div>
  ));

  return { alertBanners, walkOff, walkTitle, frozen: !connected };
}
