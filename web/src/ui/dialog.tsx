import { Modal, type ModalProps } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { modals } from '@mantine/modals';
import { useState, type FormEvent, type ReactNode } from 'react';
import { AlertIcon } from './icons';
import './dialog.css';

/**
 * The approved "Action dialog": a centred card on larger screens and a bottom sheet on phones,
 * with a title, an optional context line, the content, and a footer of "Go back" + one action.
 * Mantine's Modal still provides the focus trap, Escape-to-close and the overlay.
 */
export type Tone = 'primary' | 'danger' | 'amber' | 'plum';

const isPhone = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches;

export function dialogProps(phone = isPhone()): Partial<ModalProps> {
  return {
    size: 480,
    radius: 22,
    centered: !phone,
    padding: 0,
    closeButtonProps: { 'aria-label': 'Close' },
    transitionProps: phone ? { transition: 'slide-up', duration: 180 } : { transition: 'pop', duration: 140 },
    classNames: {
      inner: 'dlg-inner',
      content: 'dlg-content',
      header: 'dlg-header',
      title: 'dlg-title',
      close: 'dlg-close',
      body: 'dlg-body',
    },
  };
}

/** The same dialog for components that keep their own state (move, change, hold). */
export function ActionModal({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  const phone = useMediaQuery('(max-width: 767px)') ?? false;
  return (
    <Modal opened onClose={onClose} title={title} {...dialogProps(phone)}>
      {children}
    </Modal>
  );
}

/** Opens a dialog and resolves with what it finishes with, or `cancel` when it is closed. */
export function openDialog<T>(title: ReactNode, render: (finish: (value: T) => void) => ReactNode, cancel: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const settle = (value: T) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const id = modals.open({
      ...dialogProps(),
      title,
      onClose: () => settle(cancel),
      children: render((value) => {
        settle(value);
        modals.close(id);
      }),
    });
  });
}

export function DialogContext({ children }: { children: ReactNode }) {
  return <p className="dlg-context">{children}</p>;
}

export function DialogNote({ children }: { children: ReactNode }) {
  return (
    <div className="dlg-note">
      <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 11v5M12 8h.01" />
      </svg>
      <span>{children}</span>
    </div>
  );
}

/** Scrolling middle part. */
export function DialogScroll({ children }: { children: ReactNode }) {
  return <div className="dlg-scroll">{children}</div>;
}

export function DialogFooter({
  back = 'Go back',
  onBack,
  go,
  tone = 'primary',
  blocked = false,
  onGo,
}: {
  back?: string;
  onBack: () => void;
  go: string;
  tone?: Tone;
  blocked?: boolean;
  /** Leave out to make the action the form's submit button. */
  onGo?: () => void;
}) {
  return (
    <div className="dlg-foot">
      <button type="button" className="dlg-back" onClick={onBack}>
        {back}
      </button>
      <button type={onGo ? 'button' : 'submit'} className={`dlg-go dlg-go--${tone}`} disabled={blocked} onClick={onGo}>
        {go}
      </button>
    </div>
  );
}

/** Radio cards for the audit-log reason, with "Other" + a short description. */
export function ReasonChoices({
  options,
  choice,
  other,
  onChoice,
  onOther,
}: {
  options: string[];
  choice: string | null;
  other: string;
  onChoice: (c: string) => void;
  onOther: (v: string) => void;
}) {
  return (
    <fieldset className="dlg-fieldset">
      <legend className="dlg-legend">Reason</legend>
      {[...options, 'Other'].map((r) => (
        <label key={r} className="dlg-radio">
          <input type="radio" name="reason" className="sr-only" checked={choice === r} onChange={() => onChoice(r)} />
          <span className="dlg-radio__ring" aria-hidden="true" />
          {r}
        </label>
      ))}
      {choice === 'Other' && (
        <label className="dlg-field">
          <span className="dlg-label">Describe</span>
          <input className="dlg-input" type="text" value={other} placeholder="A few words" onChange={(e) => onOther(e.currentTarget.value)} data-autofocus />
        </label>
      )}
      <span className="dlg-hint">Saved in the audit log with your name.</span>
    </fieldset>
  );
}

export const reasonOf = (choice: string | null, other: string) => (choice === 'Other' ? other.trim() : choice) || null;

export type ReasonOptions = { context?: string; text?: string; note?: string; go?: string; tone?: Tone };

function ReasonDialog({ options, opts, finish }: { options: string[]; opts: ReasonOptions; finish: (r: string | null) => void }) {
  const [choice, setChoice] = useState<string | null>(null);
  const [other, setOther] = useState('');
  const reason = reasonOf(choice, other);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (reason) finish(reason);
  };
  return (
    <form onSubmit={submit} className="dlg-form">
      <DialogScroll>
        {opts.context && <DialogContext>{opts.context}</DialogContext>}
        {opts.text && <p className="dlg-text">{opts.text}</p>}
        <ReasonChoices options={options} choice={choice} other={other} onChoice={setChoice} onOther={setOther} />
        {opts.note && <DialogNote>{opts.note}</DialogNote>}
      </DialogScroll>
      <DialogFooter onBack={() => finish(null)} go={opts.go ?? 'Continue'} tone={reason ? (opts.tone ?? 'primary') : 'primary'} blocked={!reason} />
    </form>
  );
}

/** Asks staff for a reason (recorded in the audit log). Resolves null if they go back. */
export function askReason(title: string, options: string[], opts: ReasonOptions = {}) {
  return openDialog<string | null>(title, (finish) => <ReasonDialog options={options} opts={opts} finish={finish} />, null);
}

export type ConfirmOptions = { context?: string; tone?: Tone };

/** A yes/no question. The 4th argument also takes the old Mantine colour names ('red', 'orange'). */
export function confirmAction(title: string, message: string, confirm: string, toneOrOpts: string | ConfirmOptions = {}) {
  const opts: ConfirmOptions = typeof toneOrOpts === 'string' ? { tone: toneOrOpts === 'red' ? 'danger' : toneOrOpts === 'orange' ? 'amber' : 'primary' } : toneOrOpts;
  return openDialog<boolean>(
    title,
    (finish) => (
      <div className="dlg-form">
        <DialogScroll>
          {opts.context && <DialogContext>{opts.context}</DialogContext>}
          <p className="dlg-text">{message}</p>
        </DialogScroll>
        <DialogFooter onBack={() => finish(false)} go={confirm} tone={opts.tone} onGo={() => finish(true)} />
      </div>
    ),
    false,
  );
}

/** The server asks staff to check first ("NEEDS_CONFIRMATION"). */
export function confirmWarnings(warnings: string[]) {
  return openDialog<boolean>(
    'Please check',
    (finish) => (
      <div className="dlg-form">
        <DialogScroll>
          <ul className="dlg-warnings">
            {warnings.map((w) => (
              <li key={w}>
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 3 2.5 20h19z" />
                  <path d="M12 10v4M12 17h.01" />
                </svg>
                {w}
              </li>
            ))}
          </ul>
        </DialogScroll>
        <DialogFooter onBack={() => finish(false)} go="Do it anyway" tone="amber" onGo={() => finish(true)} />
      </div>
    ),
    false,
  );
}

/** People − / + stepper and the "Agrees to share" switch (sharing only for 1–3 people). */
export function PartyFields({
  size,
  sharing,
  original,
  onSize,
  onSharing,
}: {
  size: number;
  sharing: boolean;
  original: number;
  onSize: (n: number) => void;
  onSharing: (s: boolean) => void;
}) {
  const canShare = size <= 3;
  const on = canShare && sharing;
  return (
    <div className="dlg-party">
      <div className="dlg-party__col">
        <span className="dlg-label" id="dlg-people">
          People
        </span>
        <div className="dlg-stepper" role="group" aria-labelledby="dlg-people">
          <button type="button" aria-label="One fewer" disabled={size <= 1} onClick={() => onSize(Math.max(1, size - 1))}>
            −
          </button>
          <span aria-live="polite">{size}</span>
          <button type="button" aria-label="One more" disabled={size >= 30} onClick={() => onSize(Math.min(30, size + 1))}>
            +
          </button>
        </div>
        {size !== original && <span className="dlg-was">Was {original}</span>}
      </div>
      <div className="dlg-party__col">
        <span className="dlg-label">Agrees to share</span>
        <button type="button" role="switch" aria-checked={on} disabled={!canShare} className="dlg-switch" onClick={() => onSharing(!sharing)}>
          <span>{!canShare ? 'Own table' : on ? 'Yes, can share' : 'No, own table'}</span>
          <span className={`dlg-switch__track${on ? ' is-on' : ''}`} aria-hidden="true">
            <span />
          </span>
        </button>
        {!canShare && <span className="dlg-hint">Groups of 4 or more get their own table.</span>}
      </div>
    </div>
  );
}

export type SeatCard = { value: string; title: string; note?: string; side: 'WHOLE' | 'A' | 'B' };

/** Table / side option cards, grouped "Whole table" and "One side · shares with another group". */
export function SeatCards({
  legend,
  cards,
  picked,
  multi = false,
  plum = false,
  wholeLabel = 'Whole table',
  summary,
  onPick,
}: {
  legend: string;
  cards: SeatCard[];
  picked: string[];
  multi?: boolean;
  plum?: boolean;
  wholeLabel?: string;
  summary?: { text: string; short: boolean };
  onPick: (value: string) => void;
}) {
  const whole = cards.filter((c) => c.side === 'WHOLE');
  const sides = cards.filter((c) => c.side !== 'WHOLE');
  const group = (label: string, list: SeatCard[]) =>
    list.length > 0 && (
      <>
        <span className="dlg-group">{label}</span>
        {list.map((c) => {
          const on = picked.includes(c.value);
          return (
            <label key={c.value} className={`dlg-seat${on ? ' is-on' : ''}`}>
              <input type={multi ? 'checkbox' : 'radio'} name="seat" className="sr-only" checked={on} onChange={() => onPick(c.value)} />
              <span className={`dlg-seat__icon${plum ? ' is-plum' : ''}`} data-side={c.side} aria-hidden="true">
                <span />
                <span />
              </span>
              <span className="dlg-seat__text">
                <span className="dlg-seat__title">{c.title}</span>
                {c.note && <span className="dlg-seat__note">{c.note}</span>}
              </span>
              <span className={`dlg-seat__mark${multi ? ' is-box' : ''}`} aria-hidden="true">
                {on && (
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M5 12.5 10 17l9-10" />
                  </svg>
                )}
              </span>
            </label>
          );
        })}
      </>
    );
  return (
    <fieldset className="dlg-fieldset dlg-fieldset--seats">
      <legend className="dlg-legend">{legend}</legend>
      {cards.length === 0 ? (
        <div className="dlg-empty">No free table fits this party right now.</div>
      ) : (
        <>
          {group(wholeLabel, whole)}
          {group('One side · shares with another group', sides)}
        </>
      )}
      {summary && <span className={`dlg-hint dlg-sum${summary.short ? ' is-short' : ''}`}>{summary.text}</span>}
    </fieldset>
  );
}

/** Small red inline error used inside dialogs. */
export function DialogError({ children }: { children: ReactNode }) {
  return (
    <span role="alert" className="dlg-error">
      <AlertIcon />
      {children}
    </span>
  );
}
