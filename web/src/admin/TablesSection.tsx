import { useState, type FormEvent } from 'react';
import { api, type TableView } from '../api';
import { useRun } from '../floor/actions';
import { tableBadge } from '../floor/TablePanel';
import { useFloor } from '../floor/useFloor';
import { LockIcon } from '../ui/icons';
import { AdminDialog, SectionHead } from './ui';

const TONE: Record<string, string> = { sage: 'ad-chip-ok', amber: 'ab-badge ab-badge--assigned', stone: 'ad-chip-muted', plum: 'ad-role ad-role--admin', red: 'ad-chip-bad', free: 'ad-chip-muted' };

/**
 * 3 · Table management. It keeps a live connection (useFloor), so Admin → Tables still counts
 * as a staff screen for the WhatsApp pause rule (Q66), as before.
 */
export function TablesSection() {
  const run = useRun();
  const { floor } = useFloor();
  const [number, setNumber] = useState('');
  const [capacity, setCapacity] = useState<4 | 6>(4);
  const [tried, setTried] = useState(false);
  const [outTable, setOutTable] = useState<TableView | null>(null);
  const tables = [...(floor.data?.tables ?? [])].sort((a, b) => a.number - b.number);
  const inUse = tables.filter((t) => t.status !== 'INACTIVE');
  const seats = inUse.reduce((s, t) => s + t.capacity, 0);
  const n = Number(number);
  const numberBad = !Number.isInteger(n) || n < 1 || n > 999;

  const add = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (numberBad) return;
    if (await run(() => api.addTable(n, capacity), `Table ${n} added with ${capacity} seats. It can be suggested right away.`)) {
      setNumber('');
      setTried(false);
    }
  };

  return (
    <>
      <SectionHead title="Table management" desc={`${tables.length} tables · ${seats} seats in use. Tables are never deleted, so their history stays in reports.`} />
      <div className="ad-grid2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
        <div className="ad-card ad-card__body" style={{ flexDirection: 'row', gap: 12, padding: '14px 16px', borderRadius: 16 }}>
          <span className="fp-half--locked" aria-hidden="true" style={{ width: 36, height: 36, flexShrink: 0, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--ab-stone-fg)' }}>
            <LockIcon size={18} />
          </span>
          <span style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <b style={{ fontSize: 14 }}>Temporary lock</b>
            <span className="ad-muted">
              Any staff member locks a table from the floor, with a reason (broken, reserved by management, staff use, cleaning). <b>Only an admin can unlock it.</b>
            </span>
          </span>
        </div>
        <div className="ad-card ad-card__body" style={{ flexDirection: 'row', gap: 12, padding: '14px 16px', borderRadius: 16 }}>
          <span aria-hidden="true" style={{ width: 36, height: 36, flexShrink: 0, borderRadius: 10, background: 'var(--ab-text-strong)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="12" cy="12" r="8.5" />
              <path d="m6 6 12 12" />
            </svg>
          </span>
          <span style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <b style={{ fontSize: 14 }}>Out of use (permanent)</b>
            <span className="ad-muted">
              <b>Admin only, both ways.</b> The table must be empty. It is never offered or suggested until an admin puts it back in use.
            </span>
          </span>
        </div>
      </div>

      <form className="ad-card ad-card__body ad-inline-form" style={{ borderRadius: 18, padding: 16, flexDirection: 'row', alignItems: 'flex-end' }} onSubmit={add} noValidate>
        <label className="ad-field ad-label" style={{ fontSize: 13.5, gap: 6 }}>
          New table number
          <input className={`ad-input${tried && numberBad ? ' is-bad' : ''}`} style={{ width: 150, flex: 'none' }} type="text" inputMode="numeric" maxLength={3} placeholder={String((tables.at(-1)?.number ?? 0) + 1)} value={number} onChange={(e) => setNumber(e.currentTarget.value.replace(/\D/g, ''))} />
        </label>
        <fieldset className="ad-field" style={{ margin: 0, padding: 0, border: 0, gap: 6 }}>
          <legend className="ad-label" style={{ fontSize: 13.5, padding: 0, marginBottom: 6 }}>
            Seats
          </legend>
          <div className="wi-seg pp-seg2" style={{ width: 200 }}>
            {([4, 6] as const).map((c) => (
              <button key={c} type="button" aria-pressed={capacity === c} onClick={() => setCapacity(c)}>
                {c} seats
              </button>
            ))}
          </div>
        </fieldset>
        <button type="submit" className="ab-btn ab-btn--primary" style={{ height: 48 }}>
          Add table
        </button>
        {tried && numberBad && (
          <span role="alert" className="ad-error" style={{ width: '100%' }}>
            Enter a table number from 1 to 999.
          </span>
        )}
        <span className="ad-muted" style={{ width: '100%', fontSize: 12 }}>
          Each table has side A and side B (2 seats per side on a 4-seater, 3 on a 6-seater). Seats can't be changed after adding.
        </span>
      </form>

      <section className="ad-card" aria-label="Tables">
        <div className="ad-card__head" style={{ borderBottom: '1px solid var(--ab-track)', paddingBottom: 14 }}>
          <span style={{ fontSize: 15, fontWeight: 800 }}>All tables</span>
          <span className="ad-muted">
            Sharing is <b>{floor.data?.sharingEnabled === false ? 'off' : 'on'}</b> for every table · changed in <a href="#/admin/queue">Queue rules</a>
          </span>
        </div>
        <div className="ad-table-wrap">
          <div style={{ minWidth: 680 }} className="ab-tabular">
            <div className="ad-grid-row ad-grid-row--head" style={{ gridTemplateColumns: '90px 80px 90px minmax(120px, 1fr) 170px 190px' }}>
              <span>Table</span>
              <span>Seats</span>
              <span>Sides</span>
              <span>Right now</span>
              <span>Temporary lock</span>
              <span>In use</span>
            </div>
            {tables.map((t) => {
              const inactive = t.status === 'INACTIVE';
              // The server only takes out a table with nobody on it (no allocation, hold or manual use).
              const empty = t.status === 'AVAILABLE' || t.status === 'LOCKED';
              const b = tableBadge(t);
              return (
                <div key={t.id} className="ad-grid-row" style={{ gridTemplateColumns: '90px 80px 90px minmax(120px, 1fr) 170px 190px', minHeight: 58 }}>
                  <span style={{ fontSize: 15, fontWeight: 800 }}>{t.number}</span>
                  <span>{t.capacity}</span>
                  <span className="ad-muted" style={{ fontSize: 13 }}>
                    {t.capacity / 2} + {t.capacity / 2}
                  </span>
                  <span>
                    <span className={TONE[b.tone]}>{b.label}</span>
                  </span>
                  <span>
                    {t.status === 'LOCKED' ? (
                      <button type="button" className="ab-btn ad-small-btn" onClick={() => run(() => api.unlock(t.id), `Table ${t.number} unlocked. It can be suggested again.`)}>
                        <LockIcon size={14} strokeWidth={2} />
                        Unlock
                      </button>
                    ) : (
                      <span className="ad-muted">Not locked</span>
                    )}
                  </span>
                  <span>
                    {inactive ? (
                      <button type="button" className="ab-btn ab-btn--primary ad-small-btn" onClick={() => run(() => api.setTableActive(t.id, true), `Table ${t.number} is back in use.`)}>
                        Put back in use
                      </button>
                    ) : empty ? (
                      <button type="button" className="ab-btn ad-small-btn" onClick={() => setOutTable(t)}>
                        Take out of use…
                      </button>
                    ) : (
                      <span className="ad-muted" style={{ fontSize: 12 }}>
                        In use · free it to take out
                      </span>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <AdminDialog
        opened={!!outTable}
        onClose={() => setOutTable(null)}
        title={`Take Table ${outTable?.number ?? ''} out of use?`}
        action={
          <button
            type="button"
            className="ab-btn ad-btn--dark ad-dialog__go"
            onClick={() => {
              const t = outTable!;
              setOutTable(null);
              void run(() => api.setTableActive(t.id, false), `Table ${t.number} is out of use.`);
            }}
          >
            Take out of use
          </button>
        }
      >
        <span className="ad-text">It disappears from suggestions and seat choices until an admin puts it back. Its history stays in reports. This is different from a temporary lock.</span>
      </AdminDialog>
    </>
  );
}
