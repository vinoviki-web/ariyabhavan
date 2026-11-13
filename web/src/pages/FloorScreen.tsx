import { Drawer } from '@mantine/core';
import { Spinner } from '../ui/FullPageLoader';
import { useMediaQuery } from '@mantine/hooks';
import { useState } from 'react';
import type { TokenView, User } from '../api';
import { summary, type StripKind } from '../dashboard/logic';
import '../dashboard/dashboard.css';
import { floorCounts } from '../floor/plan';
import { FloorPlan } from '../floor/FloorPlan';
import { TablePanel } from '../floor/TablePanel';
import { useFloor } from '../floor/useFloor';
import { useHostChrome } from '../floor/useHostChrome';
import { WalkInModal } from '../floor/WalkInModal';
import { CancelledAside, TokenAside } from '../queue/TokenAside';
import '../queue/queue.css';
import { useShellStatus } from '../shell/AppShell';
import { PlusIcon } from '../ui/icons';
import { PageHeader } from '../ui/PageHeader';

const COUNT_LABEL: [StripKind, string][] = [
  ['seated', 'seated'],
  ['assigned', 'assigned'],
  ['free', 'free'],
  ['locked', 'locked or on hold'],
  ['release', 'need release'],
];

/** Floor plan with the selected table beside it (approved "Floor plan + table panel · Desktop"). */
export function FloorScreen({ user }: { user: User }) {
  const live = useFloor();
  const { floor, connected } = live;
  const phone = useMediaQuery('(max-width: 767px)') ?? false;
  // The plan and the table panel fit side by side from about 1054 px; below that the panel slides in.
  const sheet = useMediaQuery('(max-width: 1053px)') ?? false;
  const { alertBanners, walkOff, walkTitle, frozen } = useHostChrome(live, user, phone);
  const [tableId, setTableId] = useState<number | null>(null);
  const [tokenId, setTokenId] = useState<string | null>(null);
  const [walkIn, setWalkIn] = useState(false);
  const data = floor.data;
  const free = data?.tables.filter((t) => t.status === 'AVAILABLE').length ?? 0;

  useShellStatus(!connected ? { text: 'Offline · read only', offline: true } : data ? { text: `Live · ${free} free ${free === 1 ? 'table' : 'tables'}`, offline: false } : null);

  if (!data) {
    return (
      <div className="db-page">
        {alertBanners}
        {floor.isPending ? <Spinner /> : <div className="qp-empty">Could not load the floor. Check the connection.</div>}
      </div>
    );
  }

  const s = summary(data);
  const counts = s.strip.reduce<Partial<Record<StripKind, number>>>((c, x) => ({ ...c, [x.kind]: (c[x.kind] ?? 0) + 1 }), {});
  const totals = floorCounts(data);
  const table = tableId !== null ? data.tables.find((t) => t.id === tableId) : undefined;
  const openToken = (t: TokenView) => setTokenId(t.id);
  const token = tokenId ? [...data.queue, ...data.atTables].find((t) => t.id === tokenId) : undefined;
  const cancelled = tokenId && !token ? data.cancelled.find((t) => t.id === tokenId) : undefined;

  const panel = table ? <TablePanel table={table} floor={data} user={user} onOpenToken={openToken} onClose={() => setTableId(null)} /> : null;

  return (
    <div className={`db-page${frozen ? ' ab-frozen' : ''}`}>
      {alertBanners}
      <PageHeader
        className="ab-keep"
        title="Floor plan"
        subtitle={`${totals.tables} tables · ${totals.seats} seats`}
        chips={COUNT_LABEL.filter(([k]) => counts[k]).map(([k, label]) => (
          <span key={k} className="fl-count">
            <span className={`fl-count__swatch db-strip__${k}`} aria-hidden="true" />
            {counts[k]} {label}
          </span>
        ))}
        actions={
          <button type="button" className="ab-btn ab-btn--primary ab-btn--lg" disabled={walkOff} title={walkOff ? walkTitle : undefined} onClick={() => setWalkIn(true)}>
            <PlusIcon />
            Walk-in
          </button>
        }
      />
      <div className="qp-columns">
        <section className="ab-card fl-card" aria-label="Floor plan">
          <div className="fl-card__head">
            <span className="ab-card__hint">
              Tap a table. Suggested tables carry a <b style={{ color: 'var(--ab-primary)' }}>NEXT</b> tag.
            </span>
            <span className="fl-key" aria-hidden="true">
              Side A
              <span className="fl-key__table">
                <span style={{ background: 'var(--ab-primary)' }} />
                <span style={{ background: 'var(--ab-text-strong)' }} />
              </span>
              Side B
            </span>
          </div>
          <FloorPlan floor={data} selected={tableId} onSelect={setTableId} />
        </section>
        {!sheet && (
          <aside className="qp-side" aria-label="Selected table">
            {panel ? (
              <div className="tpn-frame">{panel}</div>
            ) : (
              <div className="tpn-frame tpn-frame--empty">
                <span className="tp-empty__title">No table selected</span>
                <span className="tp-note">Tap a table on the plan to see who is there and what you can do.</span>
              </div>
            )}
          </aside>
        )}
      </div>

      {sheet && (
        <Drawer
          opened={!!panel}
          onClose={() => setTableId(null)}
          position={phone ? 'bottom' : 'right'}
          size={phone ? '85%' : 440}
          radius={phone ? 24 : 0}
          withCloseButton={false}
          classNames={{ body: 'ab-sheet-body' }}
        >
          {panel}
        </Drawer>
      )}
      <Drawer
        opened={!!(token || cancelled)}
        onClose={() => setTokenId(null)}
        position={phone ? 'bottom' : 'right'}
        size={phone ? '85%' : 'md'}
        radius={phone ? 24 : 0}
        withCloseButton={false}
        classNames={{ body: 'ab-sheet-body' }}
      >
        {token && <TokenAside key={token.id + token.status} token={token} floor={data} onClose={() => setTokenId(null)} onDone={() => {}} />}
        {cancelled && <CancelledAside token={cancelled} onClose={() => setTokenId(null)} />}
      </Drawer>
      <WalkInModal opened={walkIn} onClose={() => setWalkIn(false)} floor={data} />
    </div>
  );
}
