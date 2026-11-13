import { useState } from 'react';
import { api, type CancelledToken, type FloorView, type PlacementInput, type TokenView } from '../api';
import { displayName, sourceLabel } from '../dashboard/logic';
import { DECLINE_NOTE, DECLINE_REASONS } from '../dashboard/RequestBanner';
import { askReason, confirmAction, useRun } from '../floor/actions';
import { people } from '../floor/format';
import { CheckIcon } from '../ui/icons';
import { cancelText, partyText, placeText, queueText, seatChoices } from './logic';
import { ChangeDialog, HoldDialog, MoveDialog } from './TokenDialogs';
import './queue.css';

// Reason lists are unchanged from the old token panel (they go into the audit log).
const CANCEL_REASONS = ['Customer did not come', 'Customer left', 'Customer asked to cancel', 'Duplicate entry'];
const RELEASE_REASONS = ['Wrong table chosen', 'Customer wants a different table', 'Table not ready'];
const CHANGE_REASONS = ['Customer asked', 'More people arrived', 'Fewer people arrived'];

const STEPS = ['Waiting', 'Assigned', 'Arrived', 'Seated'] as const;
const STEP_OF: Record<string, number> = { WAITING: 0, HELD: 1, ARRIVED: 2, SEATED: 3, COMPLETED: 4 };
const BADGE: Record<string, [string, string]> = {
  WAITING: ['Waiting', 'waiting'],
  HELD: ['Assigned', 'assigned'],
  ARRIVED: ['Arrived', 'arrived'],
  SEATED: ['Seated', 'seated'],
  COMPLETED: ['Completed', 'completed'],
  CANCELLED: ['Cancelled', 'cancelled'],
};

const CloseIcon = () => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);

function Head({ number, status, onClose }: { number: number; status: string; onClose?: () => void }) {
  const [label, tone] = BADGE[status] ?? [status, 'waiting'];
  return (
    <div className="tp-head">
      <div className="tp-head__text">
        <span className="tp-head__eyebrow">Token</span>
        <div className="tp-head__row">
          <h2 className="tp-head__num" id="tp-h">
            {number}
          </h2>
          <span className={`tp-badge tp-badge--${tone}`}>{label}</span>
        </div>
      </div>
      {onClose && (
        <button type="button" className="ab-icon-button" aria-label="Close token panel" onClick={onClose}>
          <CloseIcon />
        </button>
      )}
    </div>
  );
}

function Steps({ status }: { status: string }) {
  const at = STEP_OF[status] ?? 0;
  return (
    <ol className="tp-steps" aria-label="Progress">
      {STEPS.map((label, i) => (
        <li key={label} className={i < at ? 'is-done' : i === at ? 'is-now' : ''}>
          <span className="tp-steps__bar" aria-hidden="true" />
          <span aria-current={i === at ? 'step' : undefined}>{label}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * The selected token (approved "Queue + token panel" board). Every button calls the same API
 * with the same reasons and confirmations as the old token panel; only the layout is new.
 */
export function TokenAside({ token, floor, onClose, onDone }: { token: TokenView; floor: FloorView; onClose?: () => void; onDone: () => void }) {
  const run = useRun();
  const [mode, setMode] = useState<'none' | 'move' | 'change' | 'hold'>('none');
  const [picked, setPicked] = useState<string[]>([]);
  const big = token.partySize > 6;
  const where = placeText(floor, token);
  const request = floor.changeRequests.find((r) => r.token.id === token.id);
  // The line under each dialog title: "Mohan · 2 people · can share · held at Table 3, side A".
  const share = token.partySize <= 3 ? (token.sharing ? ' · can share' : ' · own table') : '';
  const state =
    token.status === 'WAITING'
      ? `${sourceLabel(token).toLowerCase()} · ${queueText(token)}`
      : token.status === 'SEATED'
        ? `seated at ${where}`
        : `held at ${where}`;
  const context = `${displayName(token.name)} · ${people(token.partySize)}${share} · ${state}`;

  const act = async (fn: (ack: boolean) => Promise<unknown>, success: string) => {
    if (await run(fn, success)) onDone();
  };
  const withReason = async (
    title: string,
    options: string[],
    fn: (reason: string) => Promise<unknown>,
    success: string,
    opts: Parameters<typeof askReason>[2] = {},
  ) => {
    const reason = await askReason(title, options, { context, ...opts });
    if (reason) await act(() => fn(reason), success);
  };
  const toggle = (m: typeof mode) => setMode(m);

  const choices = token.status === 'WAITING' ? seatChoices(floor, token).filter((c) => !big || c.whole) : [];
  const chosen = choices.filter((c) => picked.includes(c.value));
  const placements: PlacementInput[] = chosen.map((c) => {
    const [tableId, placement] = c.value.split(':');
    return { tableId: Number(tableId), placement: placement as PlacementInput['placement'] };
  });
  const pick = (value: string) => setPicked(big ? (picked.includes(value) ? picked.filter((v) => v !== value) : [...picked, value]) : [value]);
  const assignLabel =
    chosen.length === 0 ? null : chosen.length === 1 ? `Assign ${chosen[0]!.title}` : `Assign Tables ${chosen.map((c) => c.title.replace('Table ', '')).join(' + ')}`;

  // Another group seated at the same table (shared table): Complete dining frees only this side.
  const sharedWith = (() => {
    for (const t of floor.tables) {
      if (t.whole) continue;
      const sides = (['A', 'B'] as const).filter((s) => t.sides[s].token?.id === token.id);
      if (sides.length !== 1) continue;
      const other = t.sides[sides[0] === 'A' ? 'B' : 'A'];
      if (other.token) return { table: t.number, mine: sides[0]!, other: sides[0] === 'A' ? 'B' : 'A', token: other.token.number };
    }
    return null;
  })();

  const more: { label: string; tone?: 'plum' | 'danger'; onClick: () => void }[] = [];
  if (token.status === 'WAITING' && !token.arrived)
    more.push({ label: 'Mark at the entrance (keeps queue place)', onClick: () => act(() => api.arrive(token.id), `Token ${token.number} marked arrived`) });
  if (token.status === 'WAITING' && big) more.push({ label: 'Hold a table for this group…', tone: 'plum', onClick: () => toggle('hold') });
  if (['HELD', 'ARRIVED', 'SEATED'].includes(token.status)) more.push({ label: 'Move to another table…', onClick: () => toggle('move') });
  if (token.status === 'HELD' || token.status === 'ARRIVED')
    more.push({
      label: 'Back to queue (keeps place)',
      onClick: () =>
        withReason(`Put token ${token.number} back in the queue?`, RELEASE_REASONS, (r) => api.release(token.id, r), `Token ${token.number} back in the queue`, {
          note: `They keep their place in the queue. ${where} becomes free.`,
          go: 'Back to queue',
        }),
    });
  if (token.status !== 'COMPLETED' && token.status !== 'CANCELLED') more.push({ label: 'Change people / sharing…', onClick: () => toggle('change') });
  if (token.status === 'WAITING' || token.status === 'HELD' || token.status === 'ARRIVED')
    more.push({
      label: 'Cancel token…',
      tone: 'danger',
      onClick: () =>
        withReason(`Cancel token ${token.number}?`, CANCEL_REASONS, (r) => api.cancel(token.id, r), `Token ${token.number} cancelled`, { go: 'Cancel token', tone: 'danger' }),
    });

  return (
    <aside className="tp" aria-labelledby="tp-h">
      <Head number={token.number} status={token.status} onClose={onClose} />
      <Steps status={token.status} />
      <dl className="tp-facts">
        <dt>Party</dt>
        <dd className="tp-facts__strong">{partyText(token)}</dd>
        <dt>Name</dt>
        <dd>{token.name || 'Not given'}</dd>
        <dt>Mobile</dt>
        <dd>{token.phone}</dd>
        <dt>Joined by</dt>
        <dd>{sourceLabel(token)}</dd>
        <dt>{token.status === 'WAITING' ? 'In queue' : 'Table'}</dt>
        <dd className="tp-facts__semi">{token.status === 'WAITING' ? queueText(token) : where}</dd>
      </dl>

      <div className="tp-body">
        {request && (
          <div className="tp-request">
            <span>
              <b>WhatsApp request</b>
              {request.minutesAgo !== null ? ` · ${request.minutesAgo} min ago` : ''}: change to <b>{people(request.partySize)}</b>
              {request.partySize <= 3 ? (request.sharing ? ', sharing' : ', own table') : ''}.
            </span>
            <div className="tp-request__actions">
              <button type="button" className="ab-btn ab-btn--primary" onClick={() => run(() => api.approveRequest(request.id), `Token ${token.number} updated to ${people(request.partySize)}.`)}>
                Approve
              </button>
              <button
                type="button"
                className="ab-btn db-request__decline"
                onClick={async () => {
                  const reason = await askReason(`Decline token ${token.number}'s request?`, DECLINE_REASONS, {
                    context: `${displayName(token.name)} wants ${people(request.partySize)}${request.partySize <= 3 ? (request.sharing ? ', sharing' : ', own table') : ''} (now ${people(token.partySize)})`,
                    note: DECLINE_NOTE,
                    go: 'Decline request',
                  });
                  if (reason) await run(() => api.declineRequest(request.id, reason), 'Request declined. The customer is told on WhatsApp.');
                }}
              >
                Decline…
              </button>
            </div>
          </div>
        )}

        {token.status === 'WAITING' && (
          <fieldset className="tp-assign">
            <legend>{big ? 'Assign tables (choose the tables to join)' : 'Assign table'}</legend>
            {choices.length === 0 ? (
              <span className="tp-note">No free table fits this party right now.</span>
            ) : (
              <div className="tp-options">
                {choices.map((c) => (
                  <button key={c.value} type="button" className="tp-option" aria-pressed={picked.includes(c.value)} onClick={() => pick(c.value)}>
                    <span className="tp-option__title">{c.title}</span>
                    <span className="tp-option__sub">{c.sub}</span>
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              className="tp-cta"
              disabled={!assignLabel}
              onClick={() =>
                act(
                  (ack) => api.allocate([{ tokenId: token.id, placements }], { acknowledgeWarnings: ack }),
                  `${chosen.map((c) => c.title).join(' + ')} assigned to token ${token.number}. Call the token number.`,
                )
              }
            >
              {assignLabel ?? 'Choose a table first'}
            </button>
            <span className="tp-note">Only tables that fit this party are shown. The server checks again before assigning.</span>
          </fieldset>
        )}

        {token.status === 'HELD' && (
          <>
            {!token.arrived && (
              <button type="button" className="tp-cta tp-cta--lg" onClick={() => act(() => api.arrive(token.id), `Token ${token.number} arrived. Seat them when they reach the table.`)}>
                <CheckIcon size={18} />
                Customer arrived
              </button>
            )}
            {/* Seating straight from Assigned stays possible, as before (decision D3). */}
            <button
              type="button"
              className={token.arrived ? 'tp-cta tp-cta--lg' : 'ab-btn tp-secondary'}
              onClick={() => act(() => api.seat(token.id), `Token ${token.number} seated.`)}
            >
              Seat now · {where}
            </button>
            {!token.arrived && <span className="tp-note">Check the token number at the entrance. This confirms the customer and keeps their table assigned.</span>}
          </>
        )}

        {token.status === 'ARRIVED' && (
          <button type="button" className="tp-cta tp-cta--lg" onClick={() => act(() => api.seat(token.id), `Token ${token.number} seated.`)}>
            <CheckIcon size={18} />
            Seat now · {where}
          </button>
        )}

        {token.status === 'SEATED' && (
          <>
            <button
              type="button"
              className="tp-cta tp-cta--lg"
              onClick={async () => {
                const ok = await confirmAction(
                  `Token ${token.number} finished dining?`,
                  `Frees ${where === 'No table' ? 'their seats' : where} and marks token ${token.number} completed. Another group at the same table stays seated.`,
                  'Yes, they have left',
                  { context: `${displayName(token.name)} · ${people(token.partySize)} · ${where}` },
                );
                if (ok) await act(() => api.completeDining(token.id), `Token ${token.number} completed dining. Only their seats are free.`);
              }}
            >
              <CheckIcon size={18} />
              Complete dining · token {token.number}
            </button>
            {sharedWith && (
              <div className="tp-warn">
                Table {sharedWith.table} is shared. This completes only token {token.number}. Token {sharedWith.token} on side {sharedWith.other} stays
                seated, and the table stays occupied until they finish too.
              </div>
            )}
          </>
        )}

        {mode === 'hold' && (
          <HoldDialog
            token={token}
            floor={floor}
            context={`${displayName(token.name)} · ${people(token.partySize)}`}
            onClose={() => setMode('none')}
            onHold={(tableId) => void act(() => api.hold(tableId, token.id), `Table held for token ${token.number}`)}
          />
        )}
        {mode === 'move' && (
          <MoveDialog
            token={token}
            floor={floor}
            context={context}
            reasons={[...RELEASE_REASONS, ...CHANGE_REASONS]}
            onClose={() => setMode('none')}
            onMove={(p, changes, reason) => void act((ack) => api.move(token.id, p, changes, reason, ack), `Token ${token.number} moved`)}
          />
        )}
        {mode === 'change' && (
          <ChangeDialog
            token={token}
            context={context}
            reasons={CHANGE_REASONS}
            onClose={() => setMode('none')}
            onSave={(change, reason) => void act(() => api.changeParty(token.id, change, reason), `Token ${token.number} updated`)}
          />
        )}

        {more.length > 0 && (
          <div className="tp-more">
            {more.map((m) => (
              <button key={m.label} type="button" className={`tp-more__btn${m.tone ? ` tp-more__btn--${m.tone}` : ''}`} onClick={m.onClick}>
                {m.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}

/** A cancelled token: why, and the Release button for any seats it still holds. */
export function CancelledAside({ token, onClose }: { token: CancelledToken; onClose?: () => void }) {
  const run = useRun();
  return (
    <aside className="tp" aria-labelledby="tp-h">
      <Head number={token.number} status="CANCELLED" onClose={onClose} />
      <div className="tp-cancelled">{cancelText(token)}</div>
      <dl className="tp-facts">
        <dt>Party</dt>
        <dd className="tp-facts__strong">{partyText(token)}</dd>
        <dt>Name</dt>
        <dd>{token.name || 'Not given'}</dd>
        <dt>Mobile</dt>
        <dd>{token.phone}</dd>
        <dt>Joined by</dt>
        <dd>{sourceLabel(token)}</dd>
      </dl>
      {token.stillHolds.length > 0 && (
        <div className="tp-body">
          {token.stillHolds.map((h) => {
            const seat = h.placement === 'WHOLE' ? `Table ${h.table}` : `Table ${h.table}, side ${h.placement}`;
            return (
              <button key={h.allocationId} type="button" className="tp-cta tp-cta--danger" onClick={() => run(() => api.releaseOrphan(h.allocationId), `${seat} released`)}>
                Release {seat}
              </button>
            );
          })}
        </div>
      )}
    </aside>
  );
}

/** Shown beside the list until a token is chosen. */
export function NoTokenSelected() {
  return (
    <aside className="tp tp--empty">
      <span className="tp-empty__title">No token selected</span>
      <span className="tp-note">Tap a token in the list to see its details and what you can do.</span>
    </aside>
  );
}
