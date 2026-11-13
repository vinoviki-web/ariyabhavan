import { useState } from 'react';
import { api, type FloorView, type Suggestion } from '../api';
import { askReason, useRun } from '../floor/actions';
import { people } from '../floor/format';
import { EmptyState } from '../ui/EmptyState';
import { CheckIcon } from '../ui/icons';
import { displayName, placementText, seatText, sourceLabel, suggestionParties, type SuggestionParty } from './logic';

const REJECT_REASONS = ['Table not ready', 'Customer not here yet', 'Customer asked for another table', 'Accessibility / special need'];
const SIDE_A = 'var(--ab-primary)';
const SIDE_B = 'var(--ab-text-strong)';

/** The little table next to a suggestion: side A green, side B charcoal; a whole-table party fills it. */
function MiniTable({ capacity, parties, large = false }: { capacity: number; parties: SuggestionParty[]; large?: boolean }) {
  const six = capacity === 6;
  const chairs = six ? [1, 2, 3] : [1, 2];
  const whole = parties.length === 1 && parties[0]?.placement === 'WHOLE';
  const on = (side: 'A' | 'B') => whole || parties.some((p) => p.placement === side);
  const top = on('A') ? SIDE_A : '#FFFFFF';
  const bottom = whole ? SIDE_A : on('B') ? SIDE_B : '#FFFFFF';
  const w = six ? '92%' : '70%';
  const chairW = six ? '24%' : '32%';
  return (
    <span className={`db-mini${large ? ' db-mini--lg' : ''}`} aria-hidden="true">
      <span className="db-mini__chairs" style={{ width: w }}>
        {chairs.map((c) => (
          <span key={c} style={{ width: chairW, background: top === '#FFFFFF' ? 'var(--ab-border-strong)' : top }} />
        ))}
      </span>
      <span className="db-mini__body" style={{ width: w }}>
        {whole ? (
          <span style={{ background: SIDE_A }} />
        ) : (
          <>
            <span style={{ background: top }} />
            <span style={{ background: bottom }} />
          </>
        )}
      </span>
      <span className="db-mini__chairs" style={{ width: w }}>
        {chairs.map((c) => (
          <span key={c} style={{ width: chairW, background: bottom === '#FFFFFF' ? 'var(--ab-border-strong)' : bottom }} />
        ))}
      </span>
    </span>
  );
}

export function useSuggestionActions(suggestion: Suggestion, floor: FloorView) {
  const run = useRun();
  const parties = suggestionParties(suggestion, floor);
  const nums = parties.map((p) => p.tokenNumber).join(' + ');
  const assign = () =>
    run(
      (ack) =>
        api.allocate(
          parties.map((p) => ({ tokenId: p.tokenId, placements: [{ tableId: suggestion.tableId, placement: p.placement }] })),
          { acknowledgeWarnings: ack, fromSuggestion: true },
        ),
      `${seatText(suggestion.tableNumber, parties)} assigned to token ${nums}. Call the token number.`,
    );
  const skip = async () => {
    const reason = await askReason(`Skip this suggestion for table ${suggestion.tableNumber}?`, REJECT_REASONS, {
      context: `Suggested: token ${nums} · ${people(parties.reduce((n, p) => n + (p.token?.partySize ?? 0), 0))}`,
      go: 'Skip suggestion',
    });
    if (!reason) return;
    await run(() => api.rejectSuggestion(parties.map((p) => p.tokenId), suggestion.tableId, reason));
  };
  return { parties, nums, assign, skip };
}

/** Phone board: one suggestion as a big "52 + 56 → Table 5" line. */
function CompactRow({ suggestion, floor }: { suggestion: Suggestion; floor: FloorView }) {
  const { parties, nums, assign, skip } = useSuggestionActions(suggestion, floor);
  const capacity = floor.tables.find((t) => t.id === suggestion.tableId)?.capacity ?? 4;
  const pair = parties.length > 1;
  const one = parties[0]?.token;
  const detail = pair
    ? `${parties.map((p, i) => `${p.tokenNumber} on side ${p.placement}`).join(' · ')} · both agreed to share`
    : one
      ? `${displayName(one.name)}, ${people(one.partySize)} · ${placementText(parties).toLowerCase()}`
      : placementText(parties);
  return (
    <div className="db-ready-m">
      <div className="db-ready-m__line">
        <MiniTable capacity={capacity} parties={parties} large />
        <span className="db-ready-m__text">
          <span className="db-ready-m__title">
            {nums} <span>→ Table {suggestion.tableNumber}</span>
          </span>
          <span className="db-ready-m__detail">{detail}</span>
        </span>
      </div>
      <div className="db-ready-m__actions">
        <button type="button" className="ab-btn ab-btn--primary" onClick={assign}>
          <CheckIcon size={16} strokeWidth={2.2} />
          Assign table
        </button>
        <button type="button" className="ab-btn" onClick={skip}>
          Skip…
        </button>
      </div>
    </div>
  );
}

function ReadyRow({ suggestion, floor, next }: { suggestion: Suggestion; floor: FloorView; next: boolean }) {
  const { parties, assign, skip } = useSuggestionActions(suggestion, floor);
  const capacity = floor.tables.find((t) => t.id === suggestion.tableId)?.capacity ?? 4;

  const single = parties.length === 1 ? parties[0]?.token : undefined;
  return (
    <div className={`db-ready${next ? ' db-ready--next' : ''}`}>
      <div className="db-ready__tiles">
        {parties.map((p) => (
          <span key={p.tokenId} className="db-ready__tile">
            {p.tokenNumber}
          </span>
        ))}
      </div>
      <div className="db-ready__who">
        {parties.map((p) => (
          <span key={p.tokenId}>
            {p.token ? displayName(p.token.name) : `Token ${p.tokenNumber}`}{' '}
            {p.token && (
              <small>
                · {people(p.token.partySize)} · {p.token.waitingMinutes} min{p.token.arrived ? ' · at the entrance' : ''}
              </small>
            )}
          </span>
        ))}
        {suggestion.kind === 'PAIR' ? (
          <span className="db-ready__note db-ready__note--share">Both agreed to share</span>
        ) : (
          single && <span className="db-ready__note">{sourceLabel(single)}</span>
        )}
      </div>
      <div className="db-ready__where">
        <MiniTable capacity={capacity} parties={parties} />
        <span className="db-ready__table">
          <b>Table {suggestion.tableNumber}</b>
          <span>{placementText(parties)}</span>
        </span>
      </div>
      <div className="db-ready__actions">
        <button type="button" className="ab-btn ab-btn--primary" onClick={assign}>
          <CheckIcon size={16} strokeWidth={2.2} />
          Assign table
        </button>
        <button type="button" className="ab-btn" onClick={skip}>
          Skip…
        </button>
      </div>
    </div>
  );
}

/** Suggestions from the server, one row each: Assign table (allocate) or Skip… (with a reason). */
export function ReadyToSeat({ floor, compact = false, tablet = false }: { floor: FloorView; compact?: boolean; tablet?: boolean }) {
  const [all, setAll] = useState(false);
  const list = all ? floor.suggestions : floor.suggestions.slice(0, 4);
  if (compact) {
    const shown = all ? floor.suggestions : floor.suggestions.slice(0, tablet ? 2 : 1);
    return (
      <section className={`ab-card db-ready-card-m${tablet ? ' db-ready-card-m--tablet' : ''}`} aria-labelledby="db-ready-m">
        <div className="db-ready-card-m__head">
          <h2 id="db-ready-m" className="db-ready-card-m__title">
            Ready to seat{' '}
            {floor.suggestions.length > 0 && (
              <span>
                · {shown.length} of {floor.suggestions.length}
              </span>
            )}
          </h2>
          {floor.suggestions.length > (tablet ? 2 : 1) && (
            <button type="button" className="ab-link" style={{ height: 32 }} onClick={() => setAll(!all)}>
              {all ? (tablet ? 'Show fewer' : 'Show one') : 'See all'}
            </button>
          )}
        </div>
        {floor.suggestions.length === 0 ? (
          <EmptyState compact icon="table" title="No suggestion right now" text="Either nobody is waiting or no free table fits the waiting parties." />
        ) : (
          shown.map((s) => <CompactRow key={`${s.tableId}-${s.kind === 'PAIR' ? s.parties[0]?.tokenId : s.tokenId}`} suggestion={s} floor={floor} />)
        )}
      </section>
    );
  }
  return (
    <section className="ab-card" aria-labelledby="db-ready">
      <div className="ab-card__head">
        <div className="ab-card__title">
          <h2 id="db-ready" className="ab-h2">
            Ready to seat
          </h2>
          {floor.suggestions.length > 0 && <span className="ab-count">{floor.suggestions.length}</span>}
        </div>
        <ol className="db-steps" aria-label="Steps">
          <li>
            <span style={{ background: 'var(--ab-primary)', color: '#fff' }}>1 Assign table</span>→
          </li>
          <li>
            <span style={{ background: 'var(--ab-assigned-bg)', color: 'var(--ab-assigned-fg)' }}>2 Customer arrived</span>→
          </li>
          <li>
            <span style={{ background: 'var(--ab-seated-bg)', color: 'var(--ab-primary)' }}>3 Seat now</span>
          </li>
        </ol>
      </div>
      {floor.suggestions.length === 0 ? (
        <EmptyState icon="table" title="No suggestion right now" text="Either nobody is waiting or no free table fits the waiting parties." />
      ) : (
        <div className="db-ready-list">
          {list.map((s, i) => (
            <ReadyRow key={`${s.tableId}-${s.kind === 'PAIR' ? s.parties[0]?.tokenId : s.tokenId}`} suggestion={s} floor={floor} next={i === 0} />
          ))}
          {floor.suggestions.length > 4 && (
            <button type="button" className="ab-link" style={{ alignSelf: 'flex-start' }} onClick={() => setAll(!all)}>
              {all ? 'Show fewer' : `Show ${floor.suggestions.length - 4} more`}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
