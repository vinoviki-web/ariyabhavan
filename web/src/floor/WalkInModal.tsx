import { Drawer, Modal } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { api, ApiError, type FloorView } from '../api';
import { ordinal } from '../queue/logic';
import { queueSearchHref } from '../shell/routes';
import { AlertIcon, CheckIcon } from '../ui/icons';
import { EMPTY, asksSharing, errorSummary, partySize, requestBody, showPhone, tenDigits, validate, type FieldError, type SizeChoice, type WalkInState } from '../walkin/logic';
import { showError } from './actions';
import { people } from './format';
import '../walkin/walkin.css';

const SIZES: SizeChoice[] = ['1', '2', '3', '4', '5', '6', '7+'];
type Screen = { kind: 'form' } | { kind: 'duplicate'; tokenNumber: number } | { kind: 'closed'; message: string } | { kind: 'done'; id: string; number: number; sent: WalkInState };

const Close = () => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);
const AddPerson = () => (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="9" cy="8" r="3.5" />
    <path d="M3 20v-.5A5.5 5.5 0 0 1 8.5 14h1a5.5 5.5 0 0 1 5.5 5.5v.5" />
    <path d="M18.5 8v6M15.5 11h6" />
  </svg>
);

function Required({ optional = false }: { optional?: boolean }) {
  return <span className={`wi-tag${optional ? ' wi-tag--optional' : ''}`}>{optional ? 'OPTIONAL' : 'REQUIRED'}</span>;
}

const sharingWords = (size: number, sharing: boolean) => (size <= 3 ? (sharing ? 'can share' : 'own table') : '');
const waWords = { no: 'No messages', ta: 'Yes, in Tamil', en: 'Yes, in English', '': '' } as const;

/** The walk-in form (approved "Walk-in form · component"): same questions, rules and request as before. */
function WalkInForm({ floor, onClose }: { floor?: FloorView; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [s, setS] = useState<WalkInState>(EMPTY);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [screen, setScreen] = useState<Screen>({ kind: 'form' });
  const set = (p: Partial<WalkInState>) => setS((prev) => ({ ...prev, ...p }));

  const v = validate(s);
  const bad = (f: FieldError) => tried && v.errors.includes(f);
  const size = partySize(s);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (v.errors.length || busy) return;
    setBusy(true);
    try {
      const r = await api.registerWalkIn(requestBody(s));
      await queryClient.invalidateQueries({ queryKey: ['floor'] });
      setScreen({ kind: 'done', id: r.token.id, number: r.token.number, sent: s });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DUPLICATE_ACTIVE_TOKEN' && typeof err.body.tokenNumber === 'number') {
        setScreen({ kind: 'duplicate', tokenNumber: err.body.tokenNumber });
      } else if (err instanceof ApiError && err.code === 'QUEUE_CLOSED') {
        setScreen({ kind: 'closed', message: err.message });
      } else {
        showError(err);
      }
    } finally {
      setBusy(false);
    }
  };

  const titles: Record<Screen['kind'], [string, string]> = {
    form: ['New walk-in', 'Gives the next token number. No table is assigned.'],
    duplicate: ['This number already has a token', 'Nothing new was created.'],
    closed: ['Registration is paused', 'No new tokens can be given right now.'],
    done: ['Walk-in registered', 'Added to the Waiting list.'],
  };
  const [title, subtitle] = titles[screen.kind];
  const ten = tenDigits(s.phone);

  return (
    <div className="wi">
      <div className="wi-head">
        <span className="wi-head__icon" aria-hidden="true">
          <AddPerson />
        </span>
        <div className="wi-head__text">
          <h2 className="wi-head__title" id="wi-title">
            {title}
          </h2>
          <span className="wi-head__sub">{subtitle}</span>
        </div>
        <button type="button" className="ab-icon-button" aria-label="Close walk-in registration" onClick={onClose}>
          <Close />
        </button>
      </div>

      {screen.kind === 'form' && (
        <form className="wi-form" onSubmit={submit} noValidate>
          <div className="wi-body">
            {tried && v.errors.length > 0 && (
              <div role="alert" className="ab-banner ab-banner--error">
                <AlertIcon />
                <span className="wi-errors">
                  <b>{errorSummary(v.errors).title}</b>
                  <span>{errorSummary(v.errors).list}</span>
                </span>
              </div>
            )}

            <fieldset className="wi-field">
              <legend className="wi-label">
                <span>How many people?</span>
                <Required />
              </legend>
              <div className="wi-sizes">
                {SIZES.map((z) => (
                  <button key={z} type="button" className={`wi-size${bad('size') ? ' is-bad' : ''}`} aria-pressed={s.size === z} onClick={() => set({ size: z })}>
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
              {bad('size') && <span className="wi-error">Choose how many people are in the group.</span>}
            </fieldset>

            <fieldset className="wi-field">
              <legend className="wi-label">
                <span>Sharing preference</span>
                <Required />
              </legend>
              {asksSharing(s) ? (
                <>
                  <span className="wi-help">Ask: “Is it OK to share a table with another group? You get your own side of the table.”</span>
                  <div className="wi-cards">
                    {(
                      [
                        ['yes', 'Can share', 'Own side of a shared table'],
                        ['no', 'Own table', 'Waits for a whole table'],
                      ] as const
                    ).map(([value, label, sub]) => (
                      <button key={value} type="button" className={`wi-card${bad('share') ? ' is-bad' : ''}`} aria-pressed={s.sharing === value} onClick={() => set({ sharing: value })}>
                        <span className="wi-radio" aria-hidden="true" />
                        <span className="wi-card__text">
                          <span className="wi-card__label">{label}</span>
                          <span className="wi-card__sub">{sub}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                  {bad('share') && <span className="wi-error">Ask the customer and choose Can share or Own table.</span>}
                </>
              ) : size > 0 ? (
                <div className="wi-fixed">
                  <span className="wi-radio wi-radio--on" aria-hidden="true" />
                  <span className="wi-card__text">
                    <span className="wi-card__label">Own table</span>
                    <span className="wi-card__sub">
                      {size > 6 ? 'Groups of 7 or more need joined tables. Staff assign them from the Queue.' : 'Groups of 4 or more always get a whole table. Only groups of 1–3 can share.'}
                    </span>
                  </span>
                </div>
              ) : (
                <span className="wi-help wi-help--muted">Choose the party size first. Groups of 1–3 are asked about sharing.</span>
              )}
            </fieldset>

            <div className="wi-field">
              <label htmlFor="wi-phone" className="wi-label">
                <span>Mobile number</span>
                <Required />
              </label>
              <div className={`wi-phone${bad('phone') ? ' is-bad' : ''}`}>
                <span className="wi-phone__prefix">+91</span>
                <input
                  id="wi-phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="off"
                  placeholder="10-digit mobile"
                  value={s.phone}
                  aria-invalid={bad('phone') || undefined}
                  aria-describedby="wi-phone-help"
                  onChange={(e) => set({ phone: e.currentTarget.value })}
                  data-autofocus
                />
              </div>
              {bad('phone') ? (
                <span id="wi-phone-help" className="wi-error">
                  {v.phoneMsg}
                </span>
              ) : (
                <span id="wi-phone-help" className="wi-help">
                  Gives the customer their token. One active token per number.
                </span>
              )}
            </div>

            <fieldset className="wi-field">
              <legend className="wi-label">
                <span>WhatsApp message when the table is ready?</span>
                <Required />
              </legend>
              <span className="wi-help">Only with the customer's yes.</span>
              <div className="wi-seg">
                {(
                  [
                    ['no', 'No'],
                    ['ta', 'Yes, Tamil'],
                    ['en', 'Yes, English'],
                  ] as const
                ).map(([value, label]) => (
                  <button key={value} type="button" aria-pressed={s.updates === value} onClick={() => set({ updates: value })}>
                    {label}
                  </button>
                ))}
              </div>
              {bad('wa') && <span className="wi-error">Ask the customer and choose No, Tamil or English.</span>}
            </fieldset>

            <div className="wi-field">
              <label htmlFor="wi-name" className="wi-label">
                <span>Customer name</span>
                <Required optional />
              </label>
              <input
                id="wi-name"
                className="wi-input"
                type="text"
                autoComplete="off"
                maxLength={80}
                placeholder="Helps staff call the group"
                value={s.name}
                onChange={(e) => set({ name: e.currentTarget.value })}
              />
            </div>
          </div>
          <div className="wi-foot">
            <span className="wi-help">Joins the end of the Waiting list. No table is assigned now.</span>
            <div className="wi-foot__buttons">
              <button type="button" className="ab-btn wi-cancel" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="wi-submit" disabled={busy}>
                <CheckIcon size={18} strokeWidth={2.2} />
                Register customer
              </button>
            </div>
          </div>
        </form>
      )}

      {screen.kind === 'duplicate' &&
        (() => {
          const existing = floor ? [...floor.queue, ...floor.atTables].find((t) => t.number === screen.tokenNumber) : undefined;
          return (
            <>
              <div className="wi-body">
                <div role="alert" className="ab-banner ab-banner--warn">
                  <AlertIcon />
                  <span>
                    <b>+91 {ten ? showPhone(ten) : s.phone} already has an active token.</b> A second token was not created, so the customer keeps their place.
                  </span>
                </div>
                <div className="wi-token">
                  <span className="ab-token-tile ab-token-tile--lg">{screen.tokenNumber}</span>
                  <span className="wi-token__text">
                    <span className="wi-token__name">{existing?.name || `Token ${screen.tokenNumber}`}</span>
                    {existing && (
                      <span className="wi-token__meta">
                        {[people(existing.partySize), sharingWords(existing.partySize, existing.sharing), existing.source === 'WHATSAPP' ? 'WhatsApp' : existing.source === 'WALKIN' ? 'Walk-in' : 'Paper']
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    )}
                  </span>
                  {existing && (
                    <span className="ab-badge ab-badge--waiting">
                      {existing.status === 'WAITING' ? `Waiting${existing.position ? ` · ${ordinal(existing.position)}` : ''}` : existing.status === 'SEATED' ? 'Seated' : 'Assigned'}
                    </span>
                  )}
                </div>
              </div>
              <div className="wi-foot wi-foot--row">
                <button type="button" className="ab-btn wi-grow" onClick={() => setScreen({ kind: 'form' })}>
                  Change number
                </button>
                <a
                  className="ab-btn ab-btn--primary wi-grow"
                  href={queueSearchHref(String(screen.tokenNumber))}
                  onClick={onClose}
                >
                  Open token {screen.tokenNumber}
                </a>
              </div>
            </>
          );
        })()}

      {screen.kind === 'closed' && (
        <>
          <div className="wi-body">
            <div role="alert" className="ab-banner ab-banner--error">
              <AlertIcon />
              <span>
                <b>{screen.message}.</b> Customers already waiting are still served.
              </span>
            </div>
          </div>
          <div className="wi-foot wi-foot--end">
            <button type="button" className="ab-btn" onClick={onClose}>
              Close
            </button>
          </div>
        </>
      )}

      {screen.kind === 'done' &&
        (() => {
          const sent = screen.sent;
          const n = partySize(sent);
          const sentTen = tenDigits(sent.phone);
          const inQueue = floor?.queue.find((t) => t.id === screen.id);
          return (
            <>
              <div className="wi-body">
                <div role="status" className="wi-done">
                  <span className="wi-done__badge">
                    <CheckIcon size={14} strokeWidth={2.4} />
                    Registered
                  </span>
                  <span className="wi-done__label">Token number</span>
                  <span className="wi-done__num">{screen.number}</span>
                  <span className="wi-done__say">Tell the customer: “Your token number is {screen.number}.”</span>
                </div>
                <dl className="wi-summary">
                  <dt>Party</dt>
                  <dd className="tp-facts__strong">{[people(n), sharingWords(n, asksSharing(sent) && sent.sharing === 'yes')].filter(Boolean).join(' · ')}</dd>
                  <dt>Mobile</dt>
                  <dd>+91 {sentTen ? showPhone(sentTen) : sent.phone}</dd>
                  <dt>WhatsApp</dt>
                  <dd>{waWords[sent.updates]}</dd>
                  <dt>Name</dt>
                  <dd>{sent.name.trim() || 'Not given'}</dd>
                </dl>
                <div className="wi-queue">
                  <span className="wi-queue__label">Now in the queue</span>
                  <div className="wi-queue__row">
                    <span className="qp-card__pos">{inQueue?.position ?? ''}</span>
                    <span className="ab-token-tile">{screen.number}</span>
                    <span className="wi-token__text">
                      <span className="wi-token__name">{sent.name.trim() || 'No name'}</span>
                      <span className="wi-token__meta">{[people(n), sharingWords(n, asksSharing(sent) && sent.sharing === 'yes'), 'Walk-in · just joined'].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className="ab-badge ab-badge--waiting">Waiting</span>
                  </div>
                  <span className="wi-help">Added at the end of the Waiting list. Tables are suggested as usual; nothing was assigned.</span>
                </div>
              </div>
              <div className="wi-foot wi-foot--row">
                <button
                  type="button"
                  className="ab-btn wi-grow"
                  onClick={() => {
                    setS(EMPTY);
                    setTried(false);
                    setScreen({ kind: 'form' });
                  }}
                >
                  Register another
                </button>
                <button type="button" className="ab-btn ab-btn--primary wi-grow" onClick={onClose}>
                  Done
                </button>
              </div>
            </>
          );
        })()}
    </div>
  );
}

/** Desktop and tablet: a dialog. Phone: a bottom sheet (approved Walk-in boards). */
export function WalkInModal({ opened, onClose, floor }: { opened: boolean; onClose: () => void; floor?: FloorView }) {
  const phone = useMediaQuery('(max-width: 767px)') ?? false;
  const form = opened ? <WalkInForm floor={floor} onClose={onClose} /> : null;
  if (phone) {
    return (
      <Drawer
        opened={opened}
        onClose={onClose}
        position="bottom"
        size="92%"
        radius={24}
        withCloseButton={false}
        padding={0}
        aria-labelledby="wi-title"
        classNames={{ body: 'wi-sheet-body' }}
      >
        {form}
      </Drawer>
    );
  }
  return (
    <Modal opened={opened} onClose={onClose} withCloseButton={false} size={600} padding={0} radius={22} yOffset={36} aria-labelledby="wi-title">
      {form}
    </Modal>
  );
}
