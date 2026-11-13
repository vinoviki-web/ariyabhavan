import type { ReactNode } from 'react';
import { ArrowRightIcon } from './icons';
import { hrefFor } from '../shell/routes';

/*
 * The four host-screen alerts from the approved "Alert banner · component" board.
 * Same situations and rules as before; only the look and wording follow the design.
 */

const svg = (paths: ReactNode, size = 22) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    {paths}
  </svg>
);
const WifiOff = () =>
  svg(
    <>
      <path d="M2 8.8a15 15 0 0 1 4.2-2.7M22 8.8A15 15 0 0 0 11 5.1" />
      <path d="M5.5 12.4a10 10 0 0 1 3.1-1.9M18.5 12.4a10 10 0 0 0-2.4-1.6" />
      <path d="M9 15.9a5 5 0 0 1 6 0" />
      <path d="M12 19.5h.01" />
      <path d="m3 3 18 18" />
    </>,
  );
const Wifi = () =>
  svg(
    <>
      <path d="M2 8.8a15 15 0 0 1 20 0" />
      <path d="M5.5 12.4a10 10 0 0 1 13 0" />
      <path d="M9 15.9a5 5 0 0 1 6 0" />
      <path d="M12 19.5h.01" />
    </>,
  );
const Warning = () =>
  svg(
    <>
      <path d="M12 3 2.5 20h19z" />
      <path d="M12 10v4M12 17h.01" />
    </>,
  );
const Paused = () =>
  svg(
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M8.5 12h7" />
    </>,
  );
const Close = () => svg(<path d="M6 6l12 12M18 6 6 18" />, 18);

export type AlertKind = 'offline' | 'back' | 'emergency' | 'closed';

export function AlertBanner({
  kind,
  compact = false,
  isAdmin = false,
  frozenAt,
  lostFrom,
  lostTo,
  onRetry,
  onDismiss,
}: {
  kind: AlertKind;
  compact?: boolean;
  isAdmin?: boolean;
  /** "1:24 pm": when the screen last had fresh data. */
  frozenAt?: string;
  lostFrom?: string;
  lostTo?: string;
  onRetry?: () => void;
  onDismiss?: () => void;
}) {
  const cls = `ab-alert ab-alert--${kind}${compact ? ' ab-alert--compact' : ''}`;
  if (kind === 'offline') {
    return (
      <section role="alert" aria-live="assertive" className={cls}>
        <span className="ab-alert__icon">
          <WifiOff />
        </span>
        <span className="ab-alert__text">
          <span className="ab-alert__title">Connection lost. Switch to the paper sheet.</span>
          <span className="ab-alert__body">
            This screen shows the floor as it was at <b>{frozenAt ?? '—'}</b> and can't save changes. Give each new customer the next paper number
            and fill in the row. When the connection is back, type every row in under Paper tokens.
          </span>
          {!compact && (
            <span className="ab-alert__note">After 3 minutes with no staff screen online, WhatsApp stops giving new tokens and tells customers to come to the entrance.</span>
          )}
        </span>
        <span className="ab-alert__actions">
          <span role="status" className="ab-alert__status">
            <span className="ab-alert__spinner" aria-hidden="true" />
            Reconnecting…
          </span>
          {onRetry && (
            <button type="button" className="ab-alert__btn ab-alert__btn--light" onClick={onRetry}>
              Try again
            </button>
          )}
        </span>
      </section>
    );
  }
  if (kind === 'back') {
    return (
      <section role="status" className={cls}>
        <span className="ab-alert__icon">
          <Wifi />
        </span>
        <span className="ab-alert__text">
          <span className="ab-alert__title">Back online. Type in the paper rows now.</span>
          <span className="ab-alert__body">
            {lostFrom && lostTo ? `The connection was lost from ${lostFrom} to ${lostTo}. ` : ''}Enter every paper token from that time, so each customer keeps
            their real place. WhatsApp tokens have started again.
          </span>
        </span>
        <span className="ab-alert__actions">
          <a href={hrefFor('paper')} className="ab-alert__btn ab-alert__btn--light">
            Enter paper tokens
            <ArrowRightIcon size={16} strokeWidth={2} />
          </a>
          {onDismiss && (
            <button type="button" aria-label="Dismiss" className="ab-alert__btn ab-alert__btn--icon" onClick={onDismiss}>
              <Close />
            </button>
          )}
        </span>
      </section>
    );
  }
  if (kind === 'emergency') {
    return (
      <section role="alert" className={cls}>
        <span className="ab-alert__icon">
          <Warning />
        </span>
        <span className="ab-alert__text">
          <span className="ab-alert__title">Emergency closure. No new tokens.</span>
          <span className="ab-alert__body">WhatsApp customers have been told. Tokens and tables are kept as they were; handle them at the entrance.</span>
        </span>
        {isAdmin && (
          <a href={hrefFor('admin')} className="ab-alert__btn ab-alert__btn--outline">
            Reopen in Admin
          </a>
        )}
      </section>
    );
  }
  return (
    <section role="status" className={cls}>
      <span className="ab-alert__icon">
        <Paused />
      </span>
      <span className="ab-alert__text">
        <span className="ab-alert__title">The queue is closed to new tokens.</span>
        <span className="ab-alert__body">Customers already waiting are still served. Walk-in and WhatsApp registration are paused.</span>
      </span>
      {isAdmin && (
        <a href={hrefFor('admin')} className="ab-alert__btn ab-alert__btn--warm">
          Open the queue in Admin
        </a>
      )}
    </section>
  );
}
