import { useState } from 'react';
import { api, type CancelledToken, type FloorView, type TokenView } from '../api';
import { useRun } from '../floor/actions';
import { people } from '../floor/format';
import { hrefFor } from '../shell/routes';
import { EmptyState } from '../ui/EmptyState';
import { ChevronRightIcon } from '../ui/icons';
import { cancelledMeta, displayName, seatsOf, sourceLabel, STATUS_TABS, tokensByStatus, type StatusTab } from './logic';

/** Empty tab, in the approved "States" board's words where it has them. */
export function emptyFor(tab: string): { icon: 'list' | 'clock'; title: string; text?: string } {
  if (tab === 'waiting') return { icon: 'list', title: 'Nobody is waiting.', text: 'New tokens from walk-ins, WhatsApp and paper appear here in order.' };
  if (tab === 'assigned') return { icon: 'clock', title: 'No table is waiting for its party.', text: 'When you assign a table, the party shows here until they arrive.' };
  return { icon: 'list', title: 'Nobody here right now.' };
}

type Tab = StatusTab;

function Chips({ token, requested }: { token: TokenView; requested: boolean }) {
  return (
    <>
      {token.partySize <= 3 && (token.sharing ? <span className="ab-chip ab-chip--share">Can share</span> : <span className="ab-chip ab-chip--own">Own table</span>)}
      {token.partySize > 6 && <span className="ab-chip ab-chip--big">7+ · staff seats</span>}
      {requested && <span className="ab-chip ab-chip--request">Change requested</span>}
    </>
  );
}

const ordinal = (n: number) => {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${s}`;
};

/** Phone rows: "1st · 2 people · can share", or where they sit. */
function compactMeta(token: TokenView, where: string) {
  if (token.status !== 'WAITING') return [people(token.partySize), where].filter(Boolean).join(' · ');
  const pref = token.partySize <= 3 ? (token.sharing ? 'can share' : 'own table') : token.partySize > 6 ? '7+ · staff seats' : sourceLabel(token).toLowerCase();
  return [token.position ? ordinal(token.position) : null, people(token.partySize), pref].filter(Boolean).join(' · ');
}

function TokenRow({
  token,
  floor,
  requested,
  onOpen,
  compact,
}: {
  token: TokenView;
  floor: FloorView;
  requested: boolean;
  onOpen: () => void;
  compact: boolean;
}) {
  const run = useRun();
  const where = token.status === 'WAITING' ? '' : seatsOf(floor, token.id).join(' + ');
  if (compact) {
    return (
      <li className="ab-mrow">
        <button type="button" className="ab-qrow__open" onClick={onOpen} aria-label={`Token ${token.number}, ${displayName(token.name)}: open details`}>
          <span className="ab-token-tile ab-token-tile--lg">{token.number}</span>
          <span className="ab-qrow__text">
            <span className="ab-qrow__title">{displayName(token.name)}</span>
            <span className="ab-mrow__meta">{compactMeta(token, where)}</span>
          </span>
        </button>
        {token.status === 'WAITING' && (
          <span className="ab-mrow__end">
            <span className="ab-qrow__mins">{token.waitingMinutes} min</span>
            {token.arrived && <span className="ab-badge ab-badge--here">Here</span>}
          </span>
        )}
        {token.status === 'HELD' && !token.arrived && (
          <button type="button" className="ab-row-btn ab-mrow__btn" onClick={() => run(() => api.arrive(token.id), `Token ${token.number} arrived. Seat them when they reach the table.`)}>
            Customer
            <br />
            arrived
          </button>
        )}
        {token.status === 'HELD' && token.arrived && (
          <button type="button" className="ab-row-btn ab-mrow__btn" onClick={() => run(() => api.seat(token.id), `Token ${token.number} seated.`)}>
            Seat now
          </button>
        )}
        {token.status === 'ARRIVED' && (
          <button type="button" className="ab-row-btn ab-mrow__btn" onClick={() => run(() => api.seat(token.id), `Token ${token.number} seated.`)}>
            Seat now
          </button>
        )}
        {token.status === 'SEATED' && <span className="ab-badge ab-badge--seated">Seated</span>}
      </li>
    );
  }
  return (
    <li className="ab-qrow">
      <button type="button" className="ab-qrow__open" onClick={onOpen} aria-label={`Token ${token.number}, ${displayName(token.name)}: open details`}>
        <span className="ab-qrow__pos">{token.position ?? ''}</span>
        <span className="ab-token-tile">{token.number}</span>
        <span className="ab-qrow__text">
          <span className="ab-qrow__title">{displayName(token.name)}</span>
          <span className="ab-qrow__meta">
            {people(token.partySize)}
            {where && ` · ${where}`}
            {token.status === 'WAITING' && <Chips token={token} requested={requested} />}
          </span>
        </span>
        {token.status === 'WAITING' && <span className="ab-qrow__src">{sourceLabel(token)}</span>}
      </button>
      <span className="ab-qrow__end">
        {token.status === 'WAITING' && (
          <>
            {token.arrived && <span className="ab-badge ab-badge--here">Here</span>}
            <span className="ab-qrow__mins">{token.waitingMinutes} min</span>
          </>
        )}
        {token.status === 'HELD' && (
          <>
            <span className="ab-badge ab-badge--assigned">Assigned</span>
            {!token.arrived && (
              <button
                type="button"
                className="ab-row-btn"
                onClick={() => run(() => api.arrive(token.id), `Token ${token.number} arrived. Seat them when they reach the table.`)}
              >
                Customer arrived
              </button>
            )}
            {/* Staff may still seat an assigned party directly, as before (decision D3). */}
            <button type="button" className="ab-row-btn ab-row-btn--ghost" onClick={() => run(() => api.seat(token.id), `Token ${token.number} seated.`)}>
              Seat now
            </button>
          </>
        )}
        {token.status === 'ARRIVED' && (
          <>
            <span className="ab-badge ab-badge--arrived">Arrived</span>
            <button type="button" className="ab-row-btn" onClick={() => run(() => api.seat(token.id), `Token ${token.number} seated.`)}>
              Seat now
            </button>
          </>
        )}
        {token.status === 'SEATED' && <span className="ab-badge ab-badge--seated">Seated</span>}
      </span>
    </li>
  );
}

function CancelledRow({ token, compact }: { token: CancelledToken; compact: boolean }) {
  if (compact) {
    return (
      <li className="ab-mrow">
        <span className="ab-token-tile ab-token-tile--lg">{token.number}</span>
        <span className="ab-qrow__text">
          <span className="ab-qrow__title">{displayName(token.name)}</span>
          <span className="ab-mrow__meta">
            {people(token.partySize)} · {cancelledMeta(token)}
          </span>
        </span>
        <span className="ab-badge ab-badge--cancelled">Cancelled</span>
      </li>
    );
  }
  return (
    <li className="ab-qrow">
      <span className="ab-qrow__open" style={{ cursor: 'default' }}>
        <span className="ab-qrow__pos" />
        <span className="ab-token-tile">{token.number}</span>
        <span className="ab-qrow__text">
          <span className="ab-qrow__title">{displayName(token.name)}</span>
          <span className="ab-qrow__meta">
            {people(token.partySize)} · {cancelledMeta(token)}
          </span>
        </span>
      </span>
      <span className="ab-qrow__end">
        <span className="ab-badge ab-badge--cancelled">Cancelled</span>
      </span>
    </li>
  );
}

/** The queue by status (Waiting, Assigned, Arrived, Seated, Cancelled), with the next step on each row. */
export function QueueCard({
  floor,
  onOpenToken,
  compact = false,
}: {
  floor: FloorView;
  onOpenToken: (t: TokenView) => void;
  compact?: boolean;
}) {
  const [tab, setTab] = useState<Tab>('waiting');
  const lists = tokensByStatus(floor);
  const requested = new Set(floor.changeRequests.map((r) => r.token.id));

  return (
    <section className={compact ? 'db-queue-m' : 'ab-card'} aria-labelledby="db-queue">
      <div className={compact ? '' : 'ab-card__head ab-card__head--ruled'}>
        <h2 id="db-queue" className={compact ? 'sr-only' : 'ab-h2'}>
          Queue
        </h2>
        <div className="ab-seg ab-seg--status ab-tabular" role="group" aria-label="Show tokens by status">
          {STATUS_TABS.map((t) => (
            <button key={t.key} type="button" className="ab-seg__btn" aria-pressed={tab === t.key} onClick={() => setTab(t.key)}>
              {t.label}
              <span className="ab-seg__count">{lists[t.key].length}</span>
            </button>
          ))}
        </div>
        {!compact && (
          <a href={hrefFor('queue')} className="ab-link">
            Open queue
            <ChevronRightIcon />
          </a>
        )}
      </div>

      {lists[tab].length === 0 ? (
        <EmptyState compact={compact} {...emptyFor(tab)} />
      ) : (
        <ol className={`ab-list ab-tabular${compact ? ' ab-list--cards' : ''}`} aria-label={`${STATUS_TABS.find((t) => t.key === tab)?.label} tokens`}>
          {tab === 'cancelled'
            ? lists.cancelled.map((t) => <CancelledRow key={t.id} token={t} compact={compact} />)
            : lists[tab].map((t) => (
                <TokenRow key={t.id} token={t} floor={floor} requested={requested.has(t.id)} onOpen={() => onOpenToken(t)} compact={compact} />
              ))}
        </ol>
      )}
      {compact && lists[tab].length > 0 && (
        <p className="ab-mrow__end-note">
          End of list · {lists[tab].length} {lists[tab].length === 1 ? 'token' : 'tokens'}
        </p>
      )}
    </section>
  );
}
