import { Drawer } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useState } from 'react';
import type { FloorView, TokenView, User } from '../api';
import { QueueCard } from '../dashboard/QueueCard';
import { ReadyToSeat } from '../dashboard/ReadyToSeat';
import { RequestBanners } from '../dashboard/RequestBanner';
import { SummaryTiles } from '../dashboard/SummaryTiles';
import '../dashboard/dashboard.css';
import { tokensByStatus } from '../dashboard/logic';
import '../floor/tablepanel.css';
import { FloorPlan } from '../floor/FloorPlan';
import { TablePanel } from '../floor/TablePanel';
import { CancelledAside, TokenAside } from '../queue/TokenAside';
import { SearchField } from '../queue/SearchField';
import { useFloor } from '../floor/useFloor';
import { useHostChrome } from '../floor/useHostChrome';
import { WalkInModal } from '../floor/WalkInModal';
import { useShellStatus } from '../shell/AppShell';
import { hrefFor, queueSearchHref } from '../shell/routes';
import { Spinner } from '../ui/FullPageLoader';
import { AlertIcon, ChevronRightIcon, PaperIcon, PlusIcon } from '../ui/icons';
import { PageHeader, Pill } from '../ui/PageHeader';

/** "Thursday 12 November", in IST. */
const todayLabel = () =>
  new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long' })
    .format(new Date())
    .replace(',', '');

function findToken(floor: FloorView, id: string): TokenView | undefined {
  return (
    floor.queue.find((t) => t.id === id) ??
    floor.atTables.find((t) => t.id === id) ??
    floor.tables.flatMap((t) => [t.whole?.token, t.sides.A.token, t.sides.B.token, t.heldFor]).find((t) => t?.id === id) ??
    undefined
  );
}

export function HostScreen({ user }: { user: User }) {
  const live = useFloor();
  const { floor, connected } = live;
  const [tableId, setTableId] = useState<number | null>(null);
  const [tokenId, setTokenId] = useState<string | null>(null);
  const [walkIn, setWalkIn] = useState(false);
  const [view, setView] = useState<'queue' | 'floor'>('queue');
  const [zone, setZone] = useState<number | null>(null);
  const phone = useMediaQuery('(max-width: 767px)') ?? false;
  // Approved "Tablet host" board: 768–1199 px wide, landscape and portrait.
  const tablet = (useMediaQuery('(min-width: 768px) and (max-width: 1199px)') ?? false) && !phone;
  const portrait = useMediaQuery('(orientation: portrait)') ?? false;
  const { alertBanners, walkOff, walkTitle } = useHostChrome(live, user, phone, phone || tablet);
  const data = floor.data;

  const openTable = data && tableId !== null ? data.tables.find((t) => t.id === tableId) : undefined;
  const openToken = data && tokenId ? findToken(data, tokenId) : undefined;
  const openCancelled = data && tokenId && !openToken ? data.cancelled.find((t) => t.id === tokenId) : undefined;
  const closeToken = () => setTokenId(null);
  const closeTable = () => setTableId(null);
  const selectTable = (id: number) => setTableId(id);
  const openTokenPanel = (t: TokenView) => setTokenId(t.id);
  const tablePanel =
    data && openTable ? <TablePanel table={openTable} floor={data} user={user} onOpenToken={openTokenPanel} onClose={closeTable} /> : null;

  const mode = data?.operatingMode;

  const capacities = data ? [...new Set(data.tables.map((t) => t.capacity))].sort((a, b) => a - b) : [];
  const activeZone = zone ?? capacities[0] ?? 4;
  const freeCount = data?.tables.filter((t) => t.status === 'AVAILABLE').length ?? 0;
  useShellStatus(
    !connected
      ? { text: 'Offline · read only', offline: true }
      : data
        ? {
            text:
              view === 'floor' && phone
                ? `Live · ${freeCount} free ${freeCount === 1 ? 'table' : 'tables'}`
                : `Live · ${mode === 'OPEN' ? 'queue open' : mode === 'CLOSED' ? 'queue closed' : 'emergency closure'} · sharing ${data.sharingEnabled ? 'on' : 'off'}`,
            offline: false,
          }
        : null,
  );

  const loadState = (
    <>
      {floor.isPending && <Spinner />}
      {floor.isError && (
        <div role="alert" className="ab-banner ab-banner--error">
          <AlertIcon />
          <span>Could not load the floor. Check the connection.</span>
        </div>
      )}
    </>
  );

  const drawers = (
    <>
      {/* Phone: the table opens as a bottom sheet. On desktop it sits above the floor card. */}
      {phone && (
        <Drawer opened={!!tablePanel} onClose={closeTable} position="bottom" size="85%" radius={24} withCloseButton={false} classNames={{ body: 'ab-sheet-body' }}>
          {tablePanel}
        </Drawer>
      )}
      <Drawer
        opened={!!(openToken || openCancelled)}
        onClose={closeToken}
        position={phone ? 'bottom' : 'right'}
        size={phone ? '85%' : 'md'}
        radius={phone ? 24 : 0}
        withCloseButton={false}
        classNames={{ body: 'ab-sheet-body' }}
      >
        {data && openToken && <TokenAside key={openToken.id + openToken.status} token={openToken} floor={data} onClose={closeToken} onDone={closeToken} />}
        {data && openCancelled && <CancelledAside token={openCancelled} onClose={closeToken} />}
      </Drawer>
      <WalkInModal opened={walkIn} onClose={() => setWalkIn(false)} floor={data} />
    </>
  );

  if (phone) {
    // Approved "Dashboard · Mobile" and "Floor + shared table sheet · Mobile" boards.
    return (
      <div className={`db-page${!connected ? ' ab-frozen' : ''}`}>
        {alertBanners}
        {loadState}
        <div className="db-switch ab-keep" role="group" aria-label="View">
          <button type="button" aria-pressed={view === 'queue'} onClick={() => setView('queue')}>
            Queue
          </button>
          <button type="button" aria-pressed={view === 'floor'} onClick={() => setView('floor')}>
            Floor plan
          </button>
        </div>
        {data && view === 'queue' && (
          <>
            <RequestBanners requests={data.changeRequests} compact />
            <SummaryTiles floor={data} compact />
            <ReadyToSeat floor={data} compact />
            <QueueCard floor={data} onOpenToken={openTokenPanel} compact />
          </>
        )}
        {data && view === 'floor' && (
          <>
            {capacities.length > 1 && (
              <div className="db-zones" role="group" aria-label="Table size">
                {capacities.map((c) => {
                  const nums = data.tables.filter((t) => t.capacity === c).map((t) => t.number);
                  return (
                    <button key={c} type="button" aria-pressed={activeZone === c} onClick={() => setZone(c)}>
                      {c}-seaters · {Math.min(...nums)}–{Math.max(...nums)}
                    </button>
                  );
                })}
              </div>
            )}
            <FloorPlan floor={data} selected={tableId} onSelect={selectTable} zone={activeZone} />
          </>
        )}
        <div className="db-bottom-bar ab-keep">
          <button type="button" className="ab-btn ab-btn--primary" disabled={walkOff} title={walkOff ? walkTitle : undefined} onClick={() => setWalkIn(true)}>
            <PlusIcon />
            Walk-in
          </button>
          <a href={hrefFor('paper')} className="db-bottom-bar__paper" aria-label="Paper tokens">
            <PaperIcon />
          </a>
        </div>
        {drawers}
      </div>
    );
  }

  if (tablet) {
    const waiting = data ? tokensByStatus(data).waiting.length : 0;
    const zones = capacities.length > 1 && (
      <div className="ab-seg th-zones" role="group" aria-label="Table size">
        {capacities.map((c) => (
          <button key={c} type="button" className="ab-seg__btn" aria-pressed={activeZone === c} onClick={() => setZone(c)}>
            {c}-seaters
          </button>
        ))}
      </div>
    );
    return (
      <div className={`th-page${portrait ? ' th-page--portrait' : ''}${!connected ? ' ab-frozen' : ''}`}>
        <header className="th-top ab-keep">
          <div className="th-top__titles">
            <h1 className="th-top__title">Host screen</h1>
            {connected ? <Pill tone="live">Live</Pill> : <Pill tone="danger">Offline · read only</Pill>}
            {!portrait && mode === 'OPEN' && <Pill>Queue open</Pill>}
            {!portrait && mode === 'CLOSED' && <Pill tone="warn">Queue closed</Pill>}
            {!portrait && mode === 'EMERGENCY' && <Pill tone="dark">Emergency closure</Pill>}
            {!portrait && data && (
              <Pill>
                {waiting} waiting · {freeCount} free {freeCount === 1 ? 'table' : 'tables'}
              </Pill>
            )}
          </div>
          <div className="th-top__actions">
            <a href={hrefFor('queue')} className="th-search" aria-label="Find a token or mobile number">
              <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
            </a>
            <button type="button" className="ab-btn ab-btn--primary th-walk" disabled={walkOff} title={walkOff ? walkTitle : undefined} onClick={() => setWalkIn(true)}>
              <PlusIcon />
              Walk-in
            </button>
          </div>
        </header>
        {alertBanners}
        {loadState}
        {data && <RequestBanners requests={data.changeRequests} compact />}
        {data && (
          <div className="th-body">
            <div className="th-queue">
              <ReadyToSeat floor={data} compact tablet />
              <div className="ab-card th-queue-card">
                <QueueCard floor={data} onOpenToken={openTokenPanel} compact />
              </div>
            </div>
            <section className="ab-card th-floor" aria-labelledby="th-floor">
              <div className="th-floor__head">
                <h2 id="th-floor" className="ab-h2">
                  Floor
                </h2>
                {portrait ? zones : <span className="ab-card__hint">Tap a table</span>}
              </div>
              <div className="th-floor__plan">
                <FloorPlan floor={data} selected={tableId} onSelect={selectTable} zone={portrait ? activeZone : 'all'} legend={false} />
              </div>
              {/* The table panel covers the floor card, as on the board. */}
              {tablePanel && (
                <div className="th-floor__panel" role="dialog" aria-label="Table details">
                  {tablePanel}
                </div>
              )}
            </section>
          </div>
        )}
        {drawers}
      </div>
    );
  }

  return (
    <div className={`db-page${!connected ? ' ab-frozen' : ''}`}>
      {alertBanners}
      <PageHeader
        className="ab-keep"
        title="Dashboard"
        subtitle={todayLabel()}
        chips={
          <>
            {connected ? <Pill tone="live">Live</Pill> : <Pill tone="danger">Offline · read only</Pill>}
            {mode === 'OPEN' && <Pill>Queue open</Pill>}
            {mode === 'CLOSED' && <Pill tone="warn">Queue closed</Pill>}
            {mode === 'EMERGENCY' && <Pill tone="dark">Emergency closure</Pill>}
            {data && <Pill>{data.sharingEnabled ? 'Sharing on' : 'Sharing off'}</Pill>}
          </>
        }
        actions={
          <>
            <SearchField onSubmit={(q) => (window.location.hash = queueSearchHref(q))} />
            <button type="button" className="ab-btn ab-btn--primary ab-btn--lg" disabled={walkOff} title={walkOff ? walkTitle : undefined} onClick={() => setWalkIn(true)}>
              <PlusIcon />
              Walk-in
            </button>
          </>
        }
      />
      {loadState}
      {data && (
        <>
          <RequestBanners requests={data.changeRequests} />
          <SummaryTiles floor={data} />
          <div className="db-columns">
            <div className="db-columns__main">
              <ReadyToSeat floor={data} />
              <QueueCard floor={data} onOpenToken={openTokenPanel} />
            </div>
            <div className="db-columns__side">
              {tablePanel && (
                <section className="tpn-frame" aria-label="Selected table">
                  {tablePanel}
                </section>
              )}
              <section className="ab-card db-floor" aria-labelledby="db-floor">
                <div className="db-floor__head">
                  <div className="db-floor__titles">
                    <h2 id="db-floor" className="ab-h2">
                      Floor
                    </h2>
                    <span className="ab-card__hint">Tap a table for details and actions</span>
                  </div>
                  <a href={hrefFor('floor')} className="ab-link">
                    Full floor plan
                    <ChevronRightIcon />
                  </a>
                </div>
                <FloorPlan floor={data} selected={tableId} onSelect={selectTable} />
              </section>
            </div>
          </div>
        </>
      )}
      {drawers}
    </div>
  );
}
