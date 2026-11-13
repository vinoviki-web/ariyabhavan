import { api, type FloorView, type SeatView, type TableView, type TokenView, type User } from '../api';
import { displayName } from '../dashboard/logic';
import { useSuggestionActions } from '../dashboard/ReadyToSeat';
import { CheckIcon, LockIcon } from '../ui/icons';
import { askReason, confirmAction, useRun } from './actions';
import { people } from './format';
import { chairKind, planTable, suggestedFor, type HalfKind } from './plan';
import './tablepanel.css';

const LOCK_REASONS = ['Broken / needs repair', 'Reserved by management', 'Staff use', 'Cleaning'];

type Tone = 'sage' | 'amber' | 'stone' | 'plum' | 'red' | 'free';

/** The badge next to "Table N", in the design's words. */
export function tableBadge(t: TableView): { label: string; tone: Tone } {
  if (t.status === 'INACTIVE') return { label: 'Out of use', tone: 'stone' };
  if (t.status === 'LOCKED') return { label: 'Locked', tone: 'stone' };
  if (t.status === 'RESERVED') return { label: 'Big-group hold', tone: 'plum' };
  if (t.needsRelease) return { label: 'Needs release', tone: 'red' };
  if (t.whole) {
    if (t.whole.status === 'HELD') return t.whole.token?.status === 'ARRIVED' ? { label: 'Arrived', tone: 'amber' } : { label: 'Assigned', tone: 'amber' };
    return { label: 'Seated', tone: 'sage' };
  }
  if (t.status === 'OCCUPIED') return { label: 'In use', tone: 'sage' };
  const a = t.sides.A;
  const b = t.sides.B;
  const held = (s: SeatView) => s.status === 'HELD';
  const seated = (s: SeatView) => s.status === 'OCCUPIED';
  if (seated(a) && seated(b)) return { label: 'Shared · 2 groups', tone: 'sage' };
  if (held(a) && held(b)) return { label: 'Assigned', tone: 'amber' };
  if (held(a) || held(b)) return { label: `Side ${held(a) ? 'A' : 'B'} assigned`, tone: 'amber' };
  if (seated(a) || seated(b)) return { label: `Occupied · side ${seated(a) ? 'A' : 'B'}`, tone: 'sage' };
  return { label: 'Free', tone: 'free' };
}

/** "A #44" → "A · Token 44", "#41" → "Token 41" for the big drawing. */
const bigText = (text: string) => text.replace(/^([AB]) #(\d+)$/, '$1 · Token $2').replace(/^#(\d+)$/, 'Token $1');

function Drawing({ t }: { t: TableView }) {
  const p = planTable(t, undefined);
  const per = t.capacity / 2;
  const chairs = (kind: ReturnType<typeof chairKind>, bottom: boolean) => (
    <span className="tpn-chairs" aria-hidden="true">
      {Array.from({ length: per }, (_, i) => (
        <span key={i} className={`fp-chair fp-chair--${kind}${bottom ? ' tpn-chair--bottom' : ''}`} />
      ))}
    </span>
  );
  return (
    <div className="tpn-drawing" aria-hidden="true">
      {chairs(p.chairsA, false)}
      <span className="tpn-body">
        {p.halves.map((h, i) => (
          <span key={i} className={`fp-half fp-half--${h.kind as HalfKind} tpn-half`}>
            {h.kind === 'arrived' && <span className="fp-half__dot" />}
            {h.kind === 'locked' && h.text === 'Locked' && <LockIcon size={13} strokeWidth={2.2} />}
            {bigText(h.text)}
          </span>
        ))}
      </span>
      {chairs(p.chairsB, true)}
    </div>
  );
}

function SideMark({ side }: { side: 'A' | 'B' | null }) {
  if (!side)
    return (
      <span className="tpn-mark tpn-mark--whole" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4" y="8" width="16" height="8" rx="2" />
          <path d="M7 4.5h3M14 4.5h3M7 19.5h3M14 19.5h3" />
        </svg>
      </span>
    );
  return (
    <span className={`tpn-mark tpn-mark--${side}`} aria-label={`Side ${side}`}>
      <small>SIDE</small>
      {side}
    </span>
  );
}

function Suggestion({ floor, table }: { floor: FloorView; table: TableView }) {
  const s = floor.suggestions.find((x) => x.tableId === table.id)!;
  const { parties, nums, assign, skip } = useSuggestionActions(s, floor);
  const text =
    parties.length > 1
      ? `Tokens ${nums} → side ${parties.map((p) => p.placement).join(' + side ')} (both agreed to share)`
      : (() => {
          const p = parties[0];
          const who = p?.token ? `Token ${p.tokenNumber} · ${p.token.name ? `${p.token.name}, ` : ''}${people(p.token.partySize)}` : `Token ${p?.tokenNumber}`;
          return `${who} → ${p?.placement === 'WHOLE' ? 'whole table' : `side ${p?.placement}`}`;
        })();
  return (
    <div className="tpn-suggest">
      <span className="tpn-suggest__label">Suggested next</span>
      <span className="tpn-suggest__text">{text}</span>
      <div className="tpn-suggest__actions">
        <button type="button" className="ab-btn ab-btn--primary" onClick={assign}>
          Assign table {table.number}
        </button>
        <button type="button" className="ab-btn" onClick={skip}>
          Skip…
        </button>
      </div>
    </div>
  );
}

/**
 * One table (approved "Table panel · component"): the drawing, one card per group with its own
 * next step, and only the table actions its state allows. Same API calls and confirmations as before.
 */
export function TablePanel({
  table,
  floor,
  user,
  onOpenToken,
  onDone,
  onClose,
}: {
  table: TableView;
  floor: FloorView;
  user: User;
  onOpenToken: (t: TokenView) => void;
  /** Called after a table action succeeds (the side drawer closes; the inline panel stays). */
  onDone?: () => void;
  onClose?: () => void;
}) {
  const run = useRun();
  const act = async (fn: () => Promise<unknown>, success: string) => {
    if ((await run(fn, success)) && onDone) onDone();
  };
  const badge = tableBadge(table);
  const per = table.capacity / 2;

  const seats: { side: 'A' | 'B' | null; label: string; seat: SeatView }[] = table.whole
    ? [{ side: null, label: 'Whole table', seat: table.whole }]
    : [
        { side: 'A', label: 'Side A', seat: table.sides.A },
        { side: 'B', label: 'Side B', seat: table.sides.B },
      ];
  const parties = seats.filter((s) => s.seat.token);
  // Two groups on one table: each finishes on its own (halves free independently).
  const shared = !table.whole && parties.length > 1;
  const empty = table.status === 'AVAILABLE';
  const hasHeld = parties.some((p) => p.seat.status === 'HELD' && !p.seat.needsRelease);
  const suggested = suggestedFor(floor).has(table.id);

  const noneText =
    table.status === 'LOCKED'
      ? 'Locked by staff. Not offered to anyone.'
      : table.status === 'INACTIVE'
        ? 'Out of use. It is never offered or suggested until an admin puts it back in use.'
        : table.status === 'RESERVED'
          ? `Kept empty for token ${table.heldFor?.number ?? ''}${table.heldFor?.name ? ` · ${table.heldFor.name}` : ''}${table.heldFor ? ` · ${people(table.heldFor.partySize)} (waiting)` : ''}.`
          : table.status === 'OCCUPIED' && !table.whole
            ? 'Occupied by staff without a token.'
            : parties.length === 0
              ? 'No one at this table.'
              : '';
  const seatedCount = parties.filter((p) => p.seat.status === 'OCCUPIED').length;

  return (
    <section className="tpn" aria-labelledby={`tpn-${table.id}`}>
      <div className="tpn-head">
        <div className="tpn-head__text">
          <div className="tpn-head__row">
            <h2 id={`tpn-${table.id}`} className="tpn-head__title">
              Table {table.number}
            </h2>
            <span className={`tpn-badge tpn-badge--${badge.tone}`}>{badge.label}</span>
          </div>
          <span className="tpn-head__sub">
            {table.capacity}-seater · {per} seats per side
          </span>
        </div>
        {onClose && (
          <button type="button" className="ab-icon-button" aria-label="Close table panel" onClick={onClose}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        )}
      </div>

      <Drawing t={table} />

      <div className="tpn-groups">
        {seats.map(({ side, label, seat }) => {
          const t = seat.token;
          if (!t) {
            if (side && seat.status === 'SHARING_PENDING')
              return (
                <div key={label} className="tpn-open">
                  <SideMark side={side} />
                  <span className="tpn-group__text">
                    <span className="tpn-open__title">Open to share</span>
                    <span className="tpn-group__meta">For a group that agreed to share</span>
                  </span>
                </div>
              );
            return null;
          }
          const status = seat.needsRelease ? 'Cancelled' : t.status === 'ARRIVED' ? 'Arrived' : seat.status === 'HELD' ? 'Assigned' : 'Seated';
          const tone = status === 'Cancelled' ? 'cancelled' : status === 'Seated' ? 'seated' : status === 'Arrived' ? 'arrived' : 'assigned';
          return (
            <div key={label} className="tpn-group">
              <button type="button" className="tpn-group__head" onClick={() => onOpenToken(t)} aria-label={`Token ${t.number}: open details`}>
                <SideMark side={side} />
                <span className="tpn-group__text">
                  <span className="tpn-group__title">
                    Token {t.number} <span>· {displayName(t.name)}</span>
                  </span>
                  <span className="tpn-group__meta">
                    {people(t.partySize)}
                    {t.partySize <= 3 ? (t.sharing ? ' · agreed to share' : ' · own table') : ''}
                  </span>
                </span>
                <span className={`ab-badge ab-badge--${tone}`}>{status}</span>
              </button>
              {status === 'Seated' && (
                <button
                  type="button"
                  className="tpn-cta"
                  onClick={async () => {
                    const ok = await confirmAction(
                      `Token ${t.number} finished dining?`,
                      shared
                        ? `Frees only ${label}. It opens at once for a waiting group that agreed to share. The other group stays seated.`
                        : `Frees table ${table.number} and marks token ${t.number} completed.`,
                      'Yes, they have left',
                      { context: `${displayName(t.name)} · ${people(t.partySize)} · Table ${table.number}${shared ? `, ${label.toLowerCase()}` : ''}` },
                    );
                    if (ok) await act(() => api.completeDining(t.id), `Token ${t.number} completed. ${shared ? `${label} is free.` : `Table ${table.number} is free.`}`);
                  }}
                >
                  <CheckIcon size={16} strokeWidth={2.2} />
                  Complete dining · token {t.number}
                </button>
              )}
              {status === 'Assigned' && (
                <>
                  <div className="tpn-pair">
                    {!t.arrived && (
                      <button type="button" className="tpn-cta" onClick={() => act(() => api.arrive(t.id), `Token ${t.number} arrived. Seat them when they reach the table.`)}>
                        Customer arrived
                      </button>
                    )}
                    {/* Seating straight from Assigned stays possible, as before (decision D3). */}
                    <button type="button" className={t.arrived ? 'tpn-cta' : 'ab-btn tpn-secondary'} onClick={() => act(() => api.seat(t.id), `Token ${t.number} seated.`)}>
                      Seat now
                    </button>
                  </div>
                  {!t.arrived && <span className="tpn-note">Check the token at the entrance first.</span>}
                </>
              )}
              {status === 'Arrived' && (
                <button type="button" className="tpn-cta" onClick={() => act(() => api.seat(t.id), `Token ${t.number} seated.`)}>
                  Seat now
                </button>
              )}
            </div>
          );
        })}
        {shared && (
          <span className="tpn-note tpn-note--wide">
            {seatedCount === 2
              ? 'Each group finishes on its own. Completing one frees only its side; the table stays occupied until both have completed.'
              : 'Each group has its own side and its own next step.'}
          </span>
        )}
        {noneText && <div className="tpn-none">{noneText}</div>}
        {suggested && empty && <Suggestion floor={floor} table={table} />}
        {suggested && !empty && table.status === 'SHARING_PENDING' && <Suggestion floor={floor} table={table} />}
      </div>

      <div className="tpn-actions">
        {parties
          .filter((p) => p.seat.needsRelease && p.seat.allocationId)
          .map((p) => (
            <button key={p.seat.allocationId} type="button" className="tpn-action tpn-action--danger" onClick={() => act(() => api.releaseOrphan(p.seat.allocationId!), `${p.label} released`)}>
              Release {table.whole ? 'table' : p.label.toLowerCase()} · token {p.seat.token?.number} cancelled
            </button>
          ))}
        {/* Groups with a token finish one by one above; this is only for a table occupied without a token. */}
        {parties.length === 0 && table.status === 'OCCUPIED' && (
          <button
            type="button"
            className="tpn-action tpn-action--primary"
            disabled={hasHeld}
            onClick={async () => {
              const ok = await confirmAction(`Mark table ${table.number} available?`, 'The table was occupied without a token. It becomes free for the next party.', 'Yes, everyone has left', {
                context: 'In use · no token',
              });
              if (ok) await act(() => api.markAvailable(table.id), `Table ${table.number} is free`);
            }}
          >
            Everyone left · mark table free
          </button>
        )}
        {empty && (
          <div className="tpn-grid">
            <button type="button" className="tpn-action" onClick={() => act(() => api.occupy(table.id), `Table ${table.number} marked occupied`)}>
              Occupy, no token
            </button>
            <button
              type="button"
              className="tpn-action"
              onClick={async () => {
                const reason = await askReason(`Lock table ${table.number}?`, LOCK_REASONS, {
                  context: `Free · ${table.capacity} seats`,
                  note: 'No one is suggested or seated here while it is locked. Only an admin can unlock it.',
                  go: 'Lock table',
                });
                if (reason) await act(() => api.lock(table.id, reason), `Table ${table.number} locked`);
              }}
            >
              <LockIcon size={15} strokeWidth={2} />
              Lock table…
            </button>
          </div>
        )}
        {table.status === 'RESERVED' && (
          <button type="button" className="tpn-action tpn-action--plum" onClick={() => act(() => api.releaseHold(table.id), `Hold on table ${table.number} released`)}>
            Release big-group hold
          </button>
        )}
        {table.status === 'LOCKED' &&
          (user.role === 'ADMIN' ? (
            <button type="button" className="tpn-action tpn-action--strong" onClick={() => act(() => api.unlock(table.id), `Table ${table.number} unlocked`)}>
              Unlock table
            </button>
          ) : (
            <span className="tpn-note">Only an admin can unlock this table.</span>
          ))}
        {floor.sharingEnabled === false && <span className="tpn-note">Sharing is switched off.</span>}
      </div>
    </section>
  );
}
