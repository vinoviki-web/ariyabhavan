import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import '../dashboard/dashboard.css';
import { people } from '../floor/format';
import { useFloor } from '../floor/useFloor';
import { nextRefDigits } from '../paper/logic';
import { PaperEntry } from '../paper/PaperEntry';
import '../paper/paper.css';
import { hrefFor } from '../shell/routes';
import { PaperIcon } from '../ui/icons';
import { PageHeader } from '../ui/PageHeader';

const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
const STATUS: Record<string, string> = { WAITING: 'Waiting', HELD: 'Assigned', ARRIVED: 'Arrived', SEATED: 'Seated', COMPLETED: 'Completed', CANCELLED: 'Cancelled' };
const SHEET_ROWS = 40; // rows on one printed sheet (paperSheetUrl default)

/**
 * After an outage: type in each row of the paper queue sheet (Q66, Q67).
 * The system orders people by when they really came, checks tables are free
 * before seating anyone, and asks before touching a possible duplicate.
 * It keeps a live connection (useFloor), so it counts as a staff screen, as before.
 */
export function PaperScreen() {
  const { floor } = useFloor();
  const entries = useQuery({ queryKey: ['paper'], queryFn: async () => (await api.paperEntries()).entries });
  const list = entries.data ?? [];
  const next = nextRefDigits(list.map((e) => e.paperRef));
  const sorted = [...list].sort((a, b) => (a.paperRef ?? '').localeCompare(b.paperRef ?? '', 'en', { numeric: true }));

  return (
    <>
      <PageHeader
        title="Paper tokens"
        subtitle="For rows written while the system was down"
        actions={
          <a className="ab-btn ab-btn--lg" href={api.paperSheetUrl()} target="_blank" rel="noreferrer">
            <PaperIcon />
            Print paper sheet
          </a>
        }
      />
      <section className="pp-info" aria-label="When to use this page">
        <span className="pp-info__icon" aria-hidden="true">
          <PaperIcon />
        </span>
        <span className="pp-info__text">
          <b>Only for paper numbers already given out</b> (P-01, P-02…) while the screen was offline. Each row keeps its paper number and joins the queue
          by the time the customer really came.
        </span>
        <a className="ab-btn" href={hrefFor('dashboard')}>
          Customer here now? Use Walk-in
        </a>
      </section>

      <div className="qp-columns">
        <section className="ab-card pp-entry-card" aria-label="Enter a paper token">
          <PaperEntry floor={floor.data} entries={list} />
        </section>

        <aside className="qp-side" aria-labelledby="pp-sheet" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="ab-card pp-sheet">
            <div className="pp-sheet__head">
              <h2 id="pp-sheet" className="ab-h2" style={{ fontSize: 16 }}>
                Today's paper sheet
              </h2>
              <span className="pp-sheet__count">
                {list.length} of {SHEET_ROWS} rows entered
              </span>
            </div>
            <ol className="pp-sheet__list ab-tabular">
              {sorted.map((e) => {
                const done = e.status === 'COMPLETED' || e.status === 'CANCELLED';
                return (
                  <li key={e.id} className="pp-sheet__row">
                    <span className="pp-chip">{e.paperRef}</span>
                    <span className="wi-token__text">
                      <span className="wi-token__name" style={{ fontSize: 13.5 }}>
                        Token {e.number} · {people(e.partySize)}
                      </span>
                      <span className="wi-token__meta" style={{ fontSize: 12 }}>
                        Came {clock(e.queuedAt)}
                      </span>
                    </span>
                    <span className={`ab-badge ${done ? 'ab-badge--waiting' : 'ab-badge--seated'}`}>{STATUS[e.status] ?? e.status}</span>
                  </li>
                );
              })}
              <li className="pp-sheet__row pp-sheet__next">
                <span className="pp-chip">P-{next}</span>
                <span className="pp-sheet__next-text">Next row on the sheet · not entered yet</span>
              </li>
            </ol>
          </section>
          <section className="pp-checks" aria-label="What the system checks">
            <span className="pp-checks__title">Before saving, the system checks</span>
            <span>
              <b>Same paper number:</b> refused if it was entered already.
            </span>
            <span>
              <b>Same mobile:</b> asks which token to keep; whoever came first.
            </span>
            <span>
              <b>Table:</b> someone eating now can only be placed on a table free in the system.
            </span>
            <span>
              <b>Times:</b> not in the future, seated after they came.
            </span>
          </section>
        </aside>
      </div>
    </>
  );
}
