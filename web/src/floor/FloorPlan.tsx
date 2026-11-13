import type { FloorView } from '../api';
import { LockIcon } from '../ui/icons';
import { planZones, type ChairKind, type PlanTable } from './plan';
import './floorplan.css';

function PersonIcon() {
  return (
    <svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" />
    </svg>
  );
}

function Chairs({ kind, count, bottom }: { kind: ChairKind; count: number; bottom?: boolean }) {
  return (
    <span className={`fp-chairs${bottom ? ' fp-chairs--bottom' : ''}`} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className={`fp-chair fp-chair--${kind}`} style={{ width: count === 3 ? '24%' : '30%' }} />
      ))}
    </span>
  );
}

function Table({ t, selected, onSelect }: { t: PlanTable; selected: boolean; onSelect: (id: number) => void }) {
  const per = t.capacity / 2;
  return (
    <button type="button" className={`fp-table fp-table--c${t.capacity}`} aria-label={t.aria} aria-pressed={selected} onClick={() => onSelect(t.id)}>
      {selected && <span className="fp-table__ring" aria-hidden="true" />}
      <span className="fp-table__head">
        <span className="fp-table__num">{t.number}</span>
        <span className="fp-table__cap">
          <PersonIcon />
          {t.capacity}
        </span>
      </span>
      <Chairs kind={t.chairsA} count={per} />
      <span className="fp-table__body">
        {t.halves.map((h, i) => (
          <span key={i} className={`fp-half fp-half--${h.kind}`}>
            {h.kind === 'arrived' && <span className="fp-half__dot" />}
            {h.kind === 'locked' && h.text === 'Locked' && <LockIcon size={11} strokeWidth={2.2} />}
            {h.text}
          </span>
        ))}
        {t.next && <span className="fp-next">NEXT</span>}
      </span>
      <Chairs kind={t.chairsB} count={per} bottom />
      <span className={`fp-table__caption fp-table__caption--${t.tone}`}>{t.caption}</span>
    </button>
  );
}

const LEGEND = [
  ['free', 'Free'],
  ['open', 'Open to share'],
  ['held', 'Assigned'],
  ['arrived', 'Arrived'],
  ['seated', 'Seated'],
  ['big', 'Big-group hold'],
  ['locked', 'Locked'],
  ['release', 'Needs release'],
] as const;

/**
 * Tables by size with side A above side B, chairs, a NEXT tag on suggested tables
 * and a caption. Positions are by number until the real room layout is known.
 */
export function FloorPlan({
  floor,
  selected,
  onSelect,
  zone = 'all',
  legend = true,
}: {
  floor: FloorView;
  selected: number | null;
  onSelect: (tableId: number) => void;
  zone?: 'all' | number;
  legend?: boolean;
}) {
  const zones = planZones(floor).filter((z) => zone === 'all' || z.capacity === zone);
  return (
    <div className="fp ab-tabular">
      {zones.map((z) => (
        <section key={z.capacity} className="fp-zone" aria-label={`${z.label} tables`}>
          <div className="fp-zone__head">
            <span className="fp-zone__label">{z.label}</span>
            <span className="fp-zone__range">{z.range}</span>
          </div>
          <div className="fp-zone__grid">
            {z.tables.map((t) => (
              <Table key={t.id} t={t} selected={selected === t.id} onSelect={onSelect} />
            ))}
          </div>
        </section>
      ))}
      {legend && (
        <div className="fp-legend">
          <div className="fp-legend__items">
            {LEGEND.map(([k, label]) => (
              <span key={k} className="fp-legend__item">
                <span className={`fp-legend__swatch fp-half--${k}`} aria-hidden="true">
                  {k === 'arrived' && <span className="fp-half__dot" />}
                </span>
                {label}
              </span>
            ))}
          </div>
          <span className="fp-pending">Layout pending · tables shown by number until the real floor plan is added</span>
        </div>
      )}
    </div>
  );
}
