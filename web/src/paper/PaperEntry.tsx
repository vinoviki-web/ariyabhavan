import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { api, ApiError, type FloorView, type PaperEntryInput } from '../api';
import { showError } from '../floor/actions';
import { people } from '../floor/format';
import { seatChoices } from '../queue/logic';
import { queueSearchHref } from '../shell/routes';
import { AlertIcon, CheckIcon, PaperIcon } from '../ui/icons';
import { showPhone, tenDigits, type SizeChoice } from '../walkin/logic';
import '../walkin/walkin.css';
import {
  clockOf,
  emptyPaper,
  fairText,
  nextRefDigits,
  OUTCOMES,
  outcomeLine,
  paperAsksShare,
  paperBody,
  paperErrorSummary,
  paperRefOf,
  paperSize,
  partyLine,
  validatePaper,
  type PaperField,
  type PaperState,
} from './logic';
import './paper.css';

type Entry = { id: string; number: number; paperRef: string | null; partySize: number; status: string; queuedAt: string };
type Duplicate = { existing: { number: number; source: string; status: string; joinedAt: string }; suggestion: 'KEEP_EXISTING' | 'KEEP_PAPER' };
type Result = { skipped: true; keptTokenNumber: number } | { skipped: false; token: { id: string; number: number }; outcome: string };
type Screen =
  | { kind: 'form'; banner?: string }
  | { kind: 'review' }
  | { kind: 'already'; tokenNumber: number | null }
  | { kind: 'same'; dup: Duplicate }
  | { kind: 'seated'; message: string }
  | { kind: 'saved'; result: Result; ref: string; outcome: PaperState['outcome']; cancelledDuplicate: number | null };

const SIZES: SizeChoice[] = ['1', '2', '3', '4', '5', '6', '7+'];
const SOURCE: Record<string, string> = { WHATSAPP: 'WhatsApp', WALKIN: 'walk-in', OFFLINE: 'paper' };
const STATUS: Record<string, string> = { WAITING: 'Waiting', HELD: 'Assigned', ARRIVED: 'Arrived', SEATED: 'Seated', COMPLETED: 'Completed', CANCELLED: 'Cancelled' };
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });

function Tag({ optional = false }: { optional?: boolean }) {
  return <span className={`wi-tag${optional ? ' wi-tag--optional' : ''}`}>{optional ? 'OPTIONAL' : 'REQUIRED'}</span>;
}

function Steps({ at }: { at: 0 | 1 | 2 }) {
  return (
    <ol className="pp-steps" aria-label="Steps">
      {['1 · Paper row', '2 · Check', '3 · Saved'].map((label, i) => (
        <li key={label} className={i < at ? 'is-done' : i === at ? 'is-now' : ''}>
          <span className="tp-steps__bar" aria-hidden="true" />
          <span aria-current={i === at ? 'step' : undefined}>{label}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * Type in one row of the paper queue sheet (approved "Paper entry · component"):
 * paper row → check → saved, with the server's refusals shown as their own screens.
 */
export function PaperEntry({ floor, entries }: { floor: FloorView | undefined; entries: Entry[] }) {
  const queryClient = useQueryClient();
  const [s, setS] = useState<PaperState>(() => emptyPaper());
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [screen, setScreen] = useState<Screen>({ kind: 'form' });
  const set = (p: Partial<PaperState>) => setS((prev) => ({ ...prev, ...p }));

  const v = validatePaper(s);
  const bad = (f: PaperField) => tried && v.errors.includes(f);
  const ref = paperRefOf(s.ref);
  const next = nextRefDigits(entries.map((e) => e.paperRef));
  const taken = ref ? entries.find((e) => e.paperRef === ref) : undefined;
  const size = paperSize(s);
  // For someone still eating: only seats free right now (as before). For history: any table.
  const freeSeats = floor && size ? seatChoices(floor, { id: '', partySize: size, sharing: size <= 3 && s.share === 'yes' }) : [];
  const anyTable = floor?.tables.map((t) => ({ value: `${t.id}:WHOLE`, title: `Table ${t.number}` })) ?? [];
  const seatTitle = (s.outcome === 'SEATED' ? freeSeats : anyTable).find((c) => c.value === s.seat)?.title ?? null;
  const ten = tenDigits(s.phone);

  const save = async (resolveDuplicate?: PaperEntryInput['resolveDuplicate']) => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await api.enterPaper(paperBody(s, resolveDuplicate));
      await queryClient.invalidateQueries({ queryKey: ['paper'] });
      await queryClient.invalidateQueries({ queryKey: ['floor'] });
      setScreen({ kind: 'saved', result: r, ref, outcome: s.outcome, cancelledDuplicate: resolveDuplicate === 'KEEP_PAPER' && screen.kind === 'same' ? screen.dup.existing.number : null });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'POSSIBLE_DUPLICATE') setScreen({ kind: 'same', dup: err.body as unknown as Duplicate });
      else if (err instanceof ApiError && err.code === 'PAPER_REF_ALREADY_ENTERED')
        setScreen({ kind: 'already', tokenNumber: typeof err.body.tokenNumber === 'number' ? err.body.tokenNumber : null });
      else if (err instanceof ApiError && err.code === 'DUPLICATE_IS_SEATED') setScreen({ kind: 'seated', message: err.message });
      else if (err instanceof ApiError && ['TABLE_CONFLICT', 'INVALID_TIME', 'TABLE_REQUIRED', 'NOT_ALLOWED', 'INVALID_PHONE'].includes(err.code))
        setScreen({ kind: 'form', banner: err.message });
      else showError(err);
    } finally {
      setBusy(false);
    }
  };

  const toReview = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (v.errors.length === 0) setScreen({ kind: 'review' });
  };
  const restart = (nextRef?: string) => {
    // A fresh row; the time they came starts at now, as before.
    setS({ ...emptyPaper(), ref: nextRef ?? '' });
    setTried(false);
    setScreen({ kind: 'form' });
  };

  const titles: Record<Screen['kind'], [string, string]> = {
    form: ['Enter a paper token', 'Type in one row from the paper queue sheet.'],
    review: ['Confirm the details', 'Nothing is saved until you press Save.'],
    already: ['Already entered', 'Nothing was saved.'],
    same: ['Same customer twice?', 'Choose which token to keep.'],
    seated: ['Cannot save this row yet', 'Nothing was saved.'],
    saved: screen.kind === 'saved' && screen.result.skipped ? ['Paper row skipped', 'The customer keeps their token.'] : ['Paper token saved', 'The paper number is now in the system.'],
  };
  const [title, subtitle] = titles[screen.kind];
  const step = screen.kind === 'saved' ? 2 : screen.kind === 'form' ? 0 : 1;

  return (
    <div className="wi pp">
      <div className="wi-head">
        <span className="wi-head__icon" aria-hidden="true">
          <PaperIcon />
        </span>
        <div className="wi-head__text">
          <h2 className="wi-head__title">{title}</h2>
          <span className="wi-head__sub">{subtitle}</span>
        </div>
      </div>
      <Steps at={step} />

      {screen.kind === 'form' && (
        <form className="wi-form" onSubmit={toReview} noValidate>
          <div className="wi-body pp-body">
            {tried && v.errors.length > 0 && (
              <div role="alert" className="ab-banner ab-banner--error">
                <AlertIcon />
                <span className="wi-errors">
                  <b>{paperErrorSummary(v.errors).title}</b>
                  <span>{paperErrorSummary(v.errors).list}</span>
                </span>
              </div>
            )}
            {screen.banner && (
              <div role="alert" className="ab-banner ab-banner--error">
                <AlertIcon />
                <span>
                  <b>{screen.banner}.</b> Nothing was saved. Correct the row and check it again.
                </span>
              </div>
            )}

            <div className="wi-field">
              <label htmlFor="pp-ref" className="wi-label">
                <span>Paper number</span>
                <Tag />
              </label>
              <div className="pp-ref-row">
                <div className={`pp-ref${bad('ref') ? ' is-bad' : ''}`}>
                  <span className="pp-ref__prefix">P-</span>
                  <input
                    id="pp-ref"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={3}
                    placeholder={next}
                    value={s.ref}
                    aria-invalid={bad('ref') || undefined}
                    onChange={(e) => set({ ref: e.currentTarget.value.replace(/\D/g, '') })}
                  />
                </div>
                {ref && !taken && (
                  <span role="status" className="pp-pill pp-pill--ok">
                    <CheckIcon size={14} strokeWidth={2.4} />
                    Not entered yet
                  </span>
                )}
                {taken && (
                  <span role="status" className="pp-pill pp-pill--taken">
                    Already entered · token {taken.number}
                  </span>
                )}
                {!s.ref && (
                  <button type="button" className="pp-next" onClick={() => set({ ref: next })}>
                    Next on the sheet: P-{next}
                  </button>
                )}
              </div>
              {bad('ref') ? (
                <span className="wi-error">{v.msg.ref}</span>
              ) : (
                <span className="wi-help">Exactly as written on the sheet. This stays the customer's number.</span>
              )}
            </div>

            <div className="pp-box">
              <span className="pp-box__label">From the paper row</span>
              <div className="pp-two">
                <div className="wi-field">
                  <label htmlFor="pp-came" className="wi-label pp-small-label">
                    <span>Time they came</span>
                    <Tag />
                  </label>
                  <input id="pp-came" className={`wi-input${bad('came') ? ' is-bad' : ''}`} type="time" value={s.came} aria-invalid={bad('came') || undefined} onChange={(e) => set({ came: e.currentTarget.value })} />
                  {bad('came') && <span className="wi-error">{v.msg.came}</span>}
                </div>
                <div className="wi-field">
                  <label htmlFor="pp-phone" className="wi-label pp-small-label">
                    <span>Mobile</span>
                    <Tag />
                  </label>
                  <input
                    id="pp-phone"
                    className={`wi-input${bad('phone') ? ' is-bad' : ''}`}
                    type="tel"
                    inputMode="tel"
                    autoComplete="off"
                    placeholder="10-digit mobile"
                    value={s.phone}
                    aria-invalid={bad('phone') || undefined}
                    onChange={(e) => set({ phone: e.currentTarget.value })}
                  />
                  {bad('phone') && <span className="wi-error">{v.msg.phone}</span>}
                </div>
              </div>
              <fieldset className="wi-field">
                <legend className="wi-label pp-small-label">
                  <span>People</span>
                  <Tag />
                </legend>
                <div className="wi-sizes">
                  {SIZES.map((z) => (
                    <button key={z} type="button" className={`wi-size pp-size${bad('size') ? ' is-bad' : ''}`} aria-pressed={s.size === z} onClick={() => set({ size: z })}>
                      {z}
                    </button>
                  ))}
                </div>
                {s.size === '7+' && (
                  <div className="wi-stepper">
                    <span>Exact number</span>
                    <button type="button" aria-label="One fewer" onClick={() => set({ bigSize: Math.max(7, s.bigSize - 1) })}>
                      −
                    </button>
                    <span aria-live="polite" className="wi-stepper__value">
                      {s.bigSize}
                    </span>
                    <button type="button" aria-label="One more" onClick={() => set({ bigSize: Math.min(30, s.bigSize + 1) })}>
                      +
                    </button>
                  </div>
                )}
                {bad('size') && <span className="wi-error">{v.msg.size}</span>}
              </fieldset>
              {paperAsksShare(s) && (
                <fieldset className="wi-field">
                  <legend className="wi-label pp-small-label">
                    <span>Share? (the Y/N column)</span>
                    <Tag />
                  </legend>
                  <div className="wi-seg pp-seg2">
                    <button type="button" aria-pressed={s.share === 'yes'} onClick={() => set({ share: 'yes' })}>
                      Y · Can share
                    </button>
                    <button type="button" aria-pressed={s.share === 'no'} onClick={() => set({ share: 'no' })}>
                      N · Own table
                    </button>
                  </div>
                  {bad('share') && <span className="wi-error">{v.msg.share}</span>}
                </fieldset>
              )}
              {size >= 4 && <span className="wi-help">Own table: groups of 4 or more don't share.</span>}
              <div className="wi-field">
                <label htmlFor="pp-name" className="wi-label pp-small-label">
                  <span>Name</span>
                  <Tag optional />
                </label>
                <input id="pp-name" className="wi-input" type="text" autoComplete="off" maxLength={80} value={s.name} onChange={(e) => set({ name: e.currentTarget.value })} />
              </div>
            </div>

            <fieldset className="wi-field">
              <legend className="wi-label">
                <span>Where are they now?</span>
                <Tag />
              </legend>
              <div className="pp-outcomes">
                {OUTCOMES.map((o) => (
                  <button key={o.key} type="button" className="pp-outcome" aria-pressed={s.outcome === o.key} onClick={() => set({ outcome: o.key, seat: null })}>
                    <span className="pp-outcome__label">{o.label}</span>
                    <span className="pp-outcome__sub">{o.sub}</span>
                  </button>
                ))}
              </div>
              {s.outcome === 'SEATED' && (
                <div className="pp-sub">
                  <span className="pp-sub__title">The table they are at now</span>
                  <span className="wi-help">Only tables that are free in the system and fit this group. This records where they already sit; nothing is suggested or assigned.</span>
                  {freeSeats.length === 0 ? (
                    <span className="wi-help">{size ? 'No free table fits — free it on the host screen first.' : 'Choose the number of people first.'}</span>
                  ) : (
                    <div className="pp-tables">
                      {freeSeats.map((c) => (
                        <button key={c.value} type="button" className={`pp-table${bad('table') ? ' is-bad' : ''}`} aria-pressed={s.seat === c.value} onClick={() => set({ seat: c.value })}>
                          {c.title}
                        </button>
                      ))}
                    </div>
                  )}
                  {bad('table') && <span className="wi-error">{v.msg.table}</span>}
                  <label className="pp-time">
                    Seated at
                    <input className="wi-input" type="time" value={s.seatedAt} onChange={(e) => set({ seatedAt: e.currentTarget.value })} />
                  </label>
                  {bad('seated') && <span className="wi-error">{v.msg.seated}</span>}
                </div>
              )}
              {s.outcome === 'LEFT' && (
                <div className="pp-sub">
                  <span className="wi-help">Saved as history for reports. They never appear on the live floor.</span>
                  <span className="pp-sub__title">Table they used (optional)</span>
                  <div className="pp-tables">
                    {anyTable.map((c) => (
                      <button key={c.value} type="button" className="pp-table" aria-pressed={s.seat === c.value} onClick={() => set({ seat: s.seat === c.value ? null : c.value })}>
                        {c.title}
                      </button>
                    ))}
                  </div>
                  <div className="pp-two">
                    <label className="pp-time">
                      Seated
                      <input className="wi-input" type="time" value={s.seatedAt} onChange={(e) => set({ seatedAt: e.currentTarget.value })} />
                    </label>
                    <label className="pp-time">
                      Left
                      <input className="wi-input" type="time" value={s.leftAt} onChange={(e) => set({ leftAt: e.currentTarget.value })} />
                    </label>
                  </div>
                  {bad('seated') && <span className="wi-error">{v.msg.seated}</span>}
                </div>
              )}
              {s.outcome === 'CANCELLED' && (
                <div className="pp-sub">
                  <span className="wi-help">Saved as cancelled ("left before being seated"). They never join the live queue.</span>
                  <label className="pp-time">
                    Left at (optional)
                    <input className="wi-input" type="time" value={s.leftAt} onChange={(e) => set({ leftAt: e.currentTarget.value })} />
                  </label>
                </div>
              )}
            </fieldset>
          </div>
          <div className="wi-foot">
            <span className="wi-help">Not a new customer: this records a paper number already given out. For someone at the entrance now, use Walk-in.</span>
            <div className="wi-foot__buttons">
              <button type="button" className="ab-btn wi-cancel" onClick={() => restart()}>
                Cancel
              </button>
              <button type="submit" className="wi-submit">
                Check details
              </button>
            </div>
          </div>
        </form>
      )}

      {screen.kind === 'review' && (
        <>
          <div className="wi-body pp-body">
            <div className="pp-card">
              <span className="pp-chip">{ref}</span>
              <span className="wi-token__text">
                <span className="wi-token__name">Check against the paper row</span>
                <span className="wi-token__meta">Saving keeps {ref} as the customer's number.</span>
              </span>
            </div>
            <dl className="wi-summary">
              <dt>Came at</dt>
              <dd>{clockOf(s.came)}</dd>
              <dt>Party</dt>
              <dd className="tp-facts__strong">{partyLine(s)}</dd>
              <dt>Mobile</dt>
              <dd>+91 {ten ? showPhone(ten) : s.phone}</dd>
              <dt>Name</dt>
              <dd>{s.name.trim() || 'Not given'}</dd>
              <dt>Now</dt>
              <dd>{outcomeLine(s, seatTitle)}</dd>
            </dl>
            <div className="ab-banner ab-banner--success">
              <CheckIcon size={18} strokeWidth={2.2} />
              <span>{fairText(s)}</span>
            </div>
          </div>
          <div className="wi-foot wi-foot--row">
            <button type="button" className="ab-btn wi-grow" onClick={() => setScreen({ kind: 'form' })}>
              Back to edit
            </button>
            <button type="button" className="ab-btn ab-btn--primary wi-grow" disabled={busy} onClick={() => save()}>
              Save {ref}
            </button>
          </div>
        </>
      )}

      {screen.kind === 'already' && (
        <>
          <div className="wi-body pp-body">
            <div role="alert" className="ab-banner ab-banner--error">
              <AlertIcon />
              <span>
                <b>{ref} has already been entered today.</b> Nothing was saved, so the customer is not in the queue twice.
              </span>
            </div>
            {(() => {
              const e = entries.find((x) => x.paperRef === ref);
              return (
                <div className="pp-card">
                  <span className="pp-chip">{ref}</span>
                  <span className="wi-token__text">
                    <span className="wi-token__name">System record token {e?.number ?? screen.tokenNumber ?? '—'}</span>
                    {e && (
                      <span className="wi-token__meta">
                        Came {clock(e.queuedAt)} · {people(e.partySize)}
                      </span>
                    )}
                  </span>
                  {e && <span className="ab-badge ab-badge--waiting">{STATUS[e.status] ?? e.status}</span>}
                </div>
              );
            })()}
            <span className="wi-help">If the number on the paper was misread, go back and correct it.</span>
          </div>
          <div className="wi-foot wi-foot--row">
            <button type="button" className="ab-btn wi-grow" onClick={() => setScreen({ kind: 'form' })}>
              Correct the number
            </button>
            <a className="ab-btn ab-btn--primary wi-grow" href={queueSearchHref(ref)}>
              Open {ref}
            </a>
          </div>
        </>
      )}

      {screen.kind === 'same' &&
        (() => {
          const ex = screen.dup.existing;
          const paperFirst = screen.dup.suggestion === 'KEEP_PAPER';
          return (
            <>
              <div className="wi-body pp-body">
                <div role="alert" className="ab-banner ab-banner--warn">
                  <AlertIcon />
                  <span>
                    <b>+91 {ten ? showPhone(ten) : s.phone} already has an active token.</b> Keep only one. Whoever came first keeps their place.
                  </span>
                </div>
                <div className={`pp-card${paperFirst ? ' pp-card--first' : ''}`}>
                  <span className="pp-chip">{ref}</span>
                  <span className="wi-token__text">
                    <span className="wi-token__name">Paper row{s.name.trim() ? ` · ${s.name.trim()}` : ''}</span>
                    <span className="wi-token__meta">
                      Came {clockOf(s.came)} · {partyLine(s)}
                    </span>
                  </span>
                  {paperFirst && <span className="ab-badge ab-badge--seated">Came first</span>}
                </div>
                <div className={`pp-card${!paperFirst ? ' pp-card--first' : ''}`}>
                  <span className="ab-token-tile ab-token-tile--lg">{ex.number}</span>
                  <span className="wi-token__text">
                    <span className="wi-token__name">Token {ex.number}</span>
                    <span className="wi-token__meta">
                      Joined by {SOURCE[ex.source] ?? ex.source} {clock(ex.joinedAt)} · {(STATUS[ex.status] ?? ex.status).toLowerCase()}
                    </span>
                  </span>
                  {!paperFirst && <span className="ab-badge ab-badge--seated">Came first</span>}
                </div>
                <span className="wi-help">
                  Keeping the paper row cancels token {ex.number} as a duplicate. Keeping token {ex.number} skips this paper row.
                </span>
              </div>
              <div className="wi-foot wi-foot--row">
                <button type="button" className={`ab-btn wi-grow${!paperFirst ? ' ab-btn--primary' : ''}`} disabled={busy} onClick={() => save('KEEP_EXISTING')}>
                  Keep token {ex.number}
                  {!paperFirst ? ' (came first)' : ''}
                </button>
                <button type="button" className={`ab-btn wi-grow${paperFirst ? ' ab-btn--primary' : ''}`} disabled={busy} onClick={() => save('KEEP_PAPER')}>
                  Keep {ref}
                  {paperFirst ? ' (came first)' : ''}
                </button>
              </div>
            </>
          );
        })()}

      {screen.kind === 'seated' && (
        <>
          <div className="wi-body pp-body">
            <div role="alert" className="ab-banner ab-banner--error">
              <AlertIcon />
              <span>
                <b>{screen.message}.</b> Nothing was saved. Check with the customer at the table first, then come back to this row.
              </span>
            </div>
          </div>
          <div className="wi-foot wi-foot--end">
            <button type="button" className="ab-btn" onClick={() => setScreen({ kind: 'form' })}>
              Back to the row
            </button>
          </div>
        </>
      )}

      {screen.kind === 'saved' &&
        (() => {
          const r = screen.result;
          const nextDigits = String(Number(screen.ref.replace(/\D/g, '')) + 1).padStart(2, '0');
          return (
            <>
              <div className="wi-body pp-body">
                <div role="status" className="wi-done">
                  <span className="wi-done__badge">
                    <CheckIcon size={14} strokeWidth={2.4} />
                    {r.skipped ? 'Skipped' : 'Saved'}
                  </span>
                  {r.skipped ? (
                    <>
                      <span className="wi-done__label">Kept token</span>
                      <span className="wi-done__num pp-done__num">{r.keptTokenNumber}</span>
                      <span className="wi-done__say">This paper row was skipped. The customer keeps token {r.keptTokenNumber} and their place.</span>
                    </>
                  ) : (
                    <>
                      <span className="wi-done__label">Paper number</span>
                      <span className="wi-done__num pp-done__num">{screen.ref}</span>
                      <span className="wi-done__say">
                        {screen.ref} stays the customer’s number.{screen.cancelledDuplicate ? ` Token ${screen.cancelledDuplicate} was cancelled as a duplicate.` : ''}
                      </span>
                    </>
                  )}
                </div>
                <span className="wi-help">
                  {r.skipped ? 'Cross the row out on the sheet.' : `System record: token ${r.token.number} (internal). Tick the row on the sheet.`}
                </span>
                {!r.skipped && (
                  <span className="pp-saved-line">
                    {screen.outcome === 'WAITING'
                      ? 'Now in the queue, by arrival time.'
                      : screen.outcome === 'SEATED'
                        ? 'Now on the floor.'
                        : screen.outcome === 'LEFT'
                          ? 'Saved as history.'
                          : 'Saved as cancelled.'}
                  </span>
                )}
              </div>
              <div className="wi-foot wi-foot--row">
                <button type="button" className="ab-btn wi-grow" onClick={() => restart()}>
                  Done
                </button>
                <button type="button" className="ab-btn ab-btn--primary wi-grow" onClick={() => restart(nextDigits)}>
                  Enter the next row · P-{nextDigits}
                </button>
              </div>
            </>
          );
        })()}
    </div>
  );
}
