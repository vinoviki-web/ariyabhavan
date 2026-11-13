import type { FloorView } from '../api';
import { ArrowRightIcon, ClockIcon, PeopleIcon } from '../ui/icons';
import { releaseText, summary } from './logic';

/** "Service at a glance": Waiting, Ready to seat, Free tables (with the table strip), Assigned tables. */
export function SummaryTiles({ floor, compact = false }: { floor: FloorView; compact?: boolean }) {
  const s = summary(floor);
  const release = releaseText(s.release);
  if (compact) {
    // Phone board: three small tiles.
    return (
      <section className="db-mini-tiles ab-tabular" aria-label="At a glance">
        <div className="db-mini-tile">
          <span className="db-mini-tile__value">{s.waiting}</span>
          <span className="db-mini-tile__label">Waiting{s.longestWait !== null && s.waiting > 0 ? ` · ${s.longestWait}m max` : ''}</span>
        </div>
        <div className="db-mini-tile">
          <span className="db-mini-tile__value">
            {s.free}
            <small> / {s.tablesInUse}</small>
          </span>
          <span className="db-mini-tile__label">Free tables</span>
        </div>
        <div className="db-mini-tile">
          <span className="db-mini-tile__value">{s.assignedTables}</span>
          <span className={`db-mini-tile__label${s.release.length ? ' db-mini-tile__label--alert' : ''}`}>
            Assigned{s.release.length ? ` · ${s.release.length} release` : ''}
          </span>
        </div>
      </section>
    );
  }
  const waitingSub =
    s.waiting === 0
      ? 'Nobody waiting'
      : [s.longestWait !== null ? `Longest ${s.longestWait} min` : null, s.atEntrance ? `${s.atEntrance} at the entrance` : null].filter(Boolean).join(' · ');

  return (
    <section className="db-tiles ab-tabular" aria-label="Service at a glance">
      <div className="db-tile">
        <div className="db-tile__head">
          Waiting
          <span className="db-tile__icon" aria-hidden="true" style={{ background: 'var(--ab-seated-bg)', color: 'var(--ab-primary)' }}>
            <PeopleIcon />
          </span>
        </div>
        <span className="db-tile__value">{s.waiting}</span>
        <span className="db-tile__sub">{waitingSub}</span>
      </div>
      <div className="db-tile">
        <div className="db-tile__head">
          Ready to seat
          <span className="db-tile__icon" aria-hidden="true" style={{ background: 'var(--ab-primary)', color: '#fff' }}>
            <ArrowRightIcon strokeWidth={1.8} />
          </span>
        </div>
        <span className="db-tile__value">{s.ready}</span>
        <span className="db-tile__sub">Suggestions to assign</span>
      </div>
      <div className="db-tile">
        <div className="db-tile__head">
          Free tables
          <span className="db-tile__of">of {s.tablesInUse}</span>
        </div>
        <span className="db-tile__value">{s.free}</span>
        <span className="db-strip" role="img" aria-label={s.stripLabel}>
          {s.strip.map((c) => (
            <span key={c.number} className={`db-strip__${c.kind}`} />
          ))}
        </span>
      </div>
      <div className="db-tile">
        <div className="db-tile__head">
          Assigned tables
          <span className="db-tile__icon" aria-hidden="true" style={{ background: 'var(--ab-warn-bg)', color: '#7a5410' }}>
            <ClockIcon />
          </span>
        </div>
        <span className="db-tile__value">{s.assignedTables}</span>
        {release ? <span className="db-tile__sub db-tile__sub--alert">{release}</span> : <span className="db-tile__sub">Held for a token</span>}
      </div>
    </section>
  );
}
