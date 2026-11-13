import { Drawer } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useEffect, useState } from 'react';
import type { CancelledToken, FloorView, TokenView, User } from '../api';
import { displayName, STATUS_TABS, tokensByStatus, type StatusTab } from '../dashboard/logic';
import { emptyFor } from '../dashboard/QueueCard';
import '../dashboard/dashboard.css';
import { describeActivity, timeOf } from '../floor/format';
import { useFloor } from '../floor/useFloor';
import { useHostChrome } from '../floor/useHostChrome';
import { WalkInModal } from '../floor/WalkInModal';
import { applyFilter, cancelledPlace, FILTERS, filterCounts, matchesQuery, placeText, rowMeta, type FilterKey } from '../queue/logic';
import '../queue/queue.css';
import { SearchField } from '../queue/SearchField';
import { CancelledAside, NoTokenSelected, TokenAside } from '../queue/TokenAside';
import { useHashQuery, useShellStatus } from '../shell/AppShell';
import { queueSearchHref } from '../shell/routes';
import { EmptyState } from '../ui/EmptyState';
import { Spinner } from '../ui/FullPageLoader';
import { PlusIcon } from '../ui/icons';
import { PageHeader } from '../ui/PageHeader';

type Tab = StatusTab | 'activity';
type Row = { kind: 'token'; token: TokenView } | { kind: 'cancelled'; token: CancelledToken };

const STATUS_BADGE: Record<string, [string, string]> = {
  HELD: ['Assigned', 'assigned'],
  ARRIVED: ['Arrived', 'arrived'],
  SEATED: ['Seated', 'seated'],
};

function QueueRow({ row, floor, selected, requested, onPick }: { row: Row; floor: FloorView; selected: boolean; requested: boolean; onPick: () => void }) {
  const t = row.token;
  const waiting = row.kind === 'token' && row.token.status === 'WAITING';
  return (
    <button type="button" className="qp-card" aria-pressed={selected} onClick={onPick}>
      <span className="qp-card__pos">{waiting ? (row.token as TokenView).position : ''}</span>
      <span className="ab-token-tile ab-token-tile--lg">{t.number}</span>
      <span className="qp-card__text">
        <span className="qp-card__title">{displayName(t.name)}</span>
        <span className="ab-qrow__meta">
          {rowMeta(t)}
          {waiting && t.partySize <= 3 && (t.sharing ? <span className="ab-chip ab-chip--share">Can share</span> : <span className="ab-chip ab-chip--own">Own table</span>)}
          {waiting && t.partySize > 6 && <span className="ab-chip ab-chip--big">7+ · staff seats</span>}
          {requested && <span className="ab-chip ab-chip--request">Change requested</span>}
        </span>
      </span>
      <span className="qp-card__end">
        {row.kind === 'cancelled' ? (
          <>
            <span className="qp-card__place">{cancelledPlace(row.token)}</span>
            <span className="ab-badge ab-badge--cancelled">Cancelled</span>
          </>
        ) : waiting ? (
          <>
            <span className="qp-card__mins">{row.token.waitingMinutes} min</span>
            {row.token.arrived && <span className="ab-badge ab-badge--here">Here</span>}
          </>
        ) : (
          <>
            <span className="qp-card__place">{placeText(floor, row.token)}</span>
            {STATUS_BADGE[row.token.status] && (
              <span className={`ab-badge ab-badge--${STATUS_BADGE[row.token.status]![1]}`}>{STATUS_BADGE[row.token.status]![0]}</span>
            )}
          </>
        )}
      </span>
    </button>
  );
}

/** The queue by status, with filters, search and the selected token's panel (approved "Queue + token panel · Desktop"). */
export function QueueScreen({ user }: { user: User }) {
  const live = useFloor();
  const { floor, connected } = live;
  const phone = useMediaQuery('(max-width: 767px)') ?? false;
  // The list and the token panel fit side by side from about 1054 px; below that the panel slides in.
  const sheet = useMediaQuery('(max-width: 1053px)') ?? false;
  const { alertBanners, walkOff, walkTitle, frozen } = useHostChrome(live, user, phone);
  const hashQ = useHashQuery();
  const [query, setQuery] = useState(hashQ);
  const [tab, setTab] = useState<Tab>('waiting');
  const [filter, setFilter] = useState<FilterKey>('all');
  const [selected, setSelected] = useState<string | null>(null);
  const [walkIn, setWalkIn] = useState(false);
  useEffect(() => setQuery(hashQ), [hashQ]);
  const data = floor.data;

  useShellStatus(
    !connected ? { text: 'Offline · read only', offline: true } : data ? { text: `Live · ${data.queue.length} waiting`, offline: false } : null,
  );

  const search = (q: string) => {
    setQuery(q);
    // Keep the search in the address so a reload shows the same list (no new history entry per key).
    window.history.replaceState(null, '', queueSearchHref(q));
  };

  if (!data) {
    return (
      <div className="db-page">
        {alertBanners}
        {floor.isPending ? (
          <Spinner />
        ) : (
          <div className="qp-empty">Could not load the queue. Check the connection.</div>
        )}
      </div>
    );
  }

  const lists = tokensByStatus(data);
  const requested = new Set(data.changeRequests.map((r) => r.token.id));
  const counts = filterCounts(lists.waiting);
  const searching = query.trim().length > 0;
  const allRows: Row[] = [
    ...lists.waiting.map((t) => ({ kind: 'token' as const, token: t })),
    ...data.atTables.map((t) => ({ kind: 'token' as const, token: t })),
    ...lists.cancelled.map((t) => ({ kind: 'cancelled' as const, token: t })),
  ];
  const rows: Row[] = searching
    ? allRows.filter((r) => matchesQuery(r.token, query))
    : tab === 'activity'
      ? []
      : tab === 'waiting'
        ? applyFilter(lists.waiting, filter).map((t) => ({ kind: 'token' as const, token: t }))
        : tab === 'cancelled'
          ? lists.cancelled.map((t) => ({ kind: 'cancelled' as const, token: t }))
          : lists[tab].map((t) => ({ kind: 'token' as const, token: t }));

  const selToken = selected ? [...data.queue, ...data.atTables].find((t) => t.id === selected) : undefined;
  const selCancelled = selected && !selToken ? data.cancelled.find((t) => t.id === selected) : undefined;
  const longest = lists.waiting.length ? Math.max(...lists.waiting.map((t) => t.waitingMinutes ?? 0)) : null;

  const panel = selToken ? (
    <TokenAside key={selToken.id + selToken.status} token={selToken} floor={data} onClose={() => setSelected(null)} onDone={() => {}} />
  ) : selCancelled ? (
    <CancelledAside token={selCancelled} onClose={() => setSelected(null)} />
  ) : null;

  return (
    <div className={`db-page${frozen ? ' ab-frozen' : ''}`}>
      {alertBanners}
      <PageHeader
        className="ab-keep"
        title="Queue"
        subtitle={longest !== null ? `Longest wait ${longest} min` : 'Nobody waiting'}
        actions={
          <>
            <SearchField value={query} onChange={search} onSubmit={search} />
            <button type="button" className="ab-btn ab-btn--primary ab-btn--lg" disabled={walkOff} title={walkOff ? walkTitle : undefined} onClick={() => setWalkIn(true)}>
              <PlusIcon />
              Walk-in
            </button>
          </>
        }
      />

      {searching ? (
        <div className="qp-results" role="status">
          {rows.length} {rows.length === 1 ? 'token matches' : 'tokens match'} “{query.trim()}”
          <button type="button" className="ab-link" onClick={() => search('')}>
            Clear search
          </button>
        </div>
      ) : (
        <>
          <div className="qp-tabs ab-tabular" role="group" aria-label="Show tokens by status">
            {STATUS_TABS.map((t) => (
              <button key={t.key} type="button" className="qp-tab" aria-pressed={tab === t.key} onClick={() => setTab(t.key)}>
                {t.label}
                <span className="qp-tab__count">{lists[t.key].length}</span>
              </button>
            ))}
            {/* Staff keep the day's activity here (decision D2); the full audit log is admin-only. */}
            <button type="button" className="qp-tab" aria-pressed={tab === 'activity'} onClick={() => setTab('activity')}>
              Activity
            </button>
          </div>
          {tab === 'waiting' && (
            <div className="qp-chips ab-tabular" role="group" aria-label="Filter the waiting list">
              {FILTERS.map((f) => (
                <button key={f.key} type="button" className="qp-chip" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
                  {f.label}
                  <span className="qp-chip__count">{counts[f.key]}</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}

      <div className="qp-columns">
        <section className="qp-list ab-tabular" aria-label="Tokens">
          {tab === 'activity' && !searching ? (
            data.activity.length === 0 ? (
              <EmptyState icon="clock" title="Nothing yet today." />
            ) : (
              <ol className="ab-list qp-activity">
                {data.activity.map((a) => (
                  <li key={a.id} className="ab-qrow" style={{ minHeight: 0, fontSize: 13.5 }}>
                    <span style={{ color: 'var(--ab-text-muted)', width: 64, flexShrink: 0 }}>{timeOf(a.at)}</span>
                    <span>
                      <b>{a.actor ?? 'System'}</b> {describeActivity(a.action, a.details)}
                    </span>
                  </li>
                ))}
              </ol>
            )
          ) : rows.length === 0 ? (
            searching ? (
              <EmptyState icon="search" title="No token matches this search." text="Check the number, or search by name or mobile." />
            ) : filter !== 'all' && tab === 'waiting' ? (
              <EmptyState icon="search" title="Nobody here matches this filter." />
            ) : (
              <EmptyState
                {...emptyFor(tab)}
                action={
                  tab === 'waiting' && !walkOff ? (
                    <button type="button" className="ab-btn ab-btn--primary" onClick={() => setWalkIn(true)}>
                      <PlusIcon size={18} />
                      Register a walk-in
                    </button>
                  ) : undefined
                }
              />
            )
          ) : (
            rows.map((r) => (
              <QueueRow
                key={r.token.id}
                row={r}
                floor={data}
                selected={selected === r.token.id}
                requested={requested.has(r.token.id)}
                onPick={() => setSelected(r.token.id)}
              />
            ))
          )}
        </section>
        {!sheet && <div className="qp-side">{panel ?? <NoTokenSelected />}</div>}
      </div>

      {sheet && (
        <Drawer
          opened={!!panel}
          onClose={() => setSelected(null)}
          position={phone ? 'bottom' : 'right'}
          size={phone ? '85%' : 440}
          radius={phone ? 24 : 0}
          withCloseButton={false}
          classNames={{ body: 'ab-sheet-body' }}
        >
          {panel}
        </Drawer>
      )}
      <WalkInModal opened={walkIn} onClose={() => setWalkIn(false)} floor={data} />
    </div>
  );
}
