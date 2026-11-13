import { useId, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { AlertIcon, BrandIcon, CheckIcon, ClockIcon, EyeIcon, EyeOffIcon } from '../ui/icons';

/*
 * Shared pieces of the sign-in pages (AuthDesk and AuthCard boards):
 * a green hero with a decorative product scene, and the form card.
 */

// Decorative sample scene from the approved design. aria-hidden: not real data.
const SCENE_QUEUE = [
  { n: 52, name: 'Karthik R', meta: '2 · can share', mins: '28m' },
  { n: 53, name: 'No name', meta: '4 · walk-in', mins: '24m' },
  { n: 54, name: 'Meena S', meta: '3 · own table', mins: '21m' },
  { n: 55, name: 'Senthil Kumar', meta: '6 · walk-in', mins: '18m' },
];
type Kind = 'S' | 'AB' | 'H' | 'F';
const SCENE_TABLES: { num: number; kind: Kind; label?: string; next?: boolean }[] = [
  { num: 1, kind: 'S', label: '#41' },
  { num: 2, kind: 'AB' },
  { num: 3, kind: 'H', label: '#51' },
  { num: 5, kind: 'F', next: true },
  { num: 11, kind: 'S', label: '#38' },
  { num: 12, kind: 'H', label: '#50' },
  { num: 14, kind: 'S', label: '#47' },
  { num: 16, kind: 'F' },
];
const HALF = { S: ['#C9DAC7', '#1B3626'], H: ['#F5E3B5', '#6A470B'], F: ['#FFFFFF', '#646A65'] } as const;

function SceneTable({ num, kind, label, next }: (typeof SCENE_TABLES)[number]) {
  const six = num > 10;
  const chairs = six ? [1, 2, 3] : [1, 2];
  const chairStyle = {
    width: `${six ? 24 : 30}%`,
    background: kind === 'S' || kind === 'AB' ? '#6F9076' : kind === 'H' ? '#CE9C42' : '#FFFFFF',
    border: kind === 'F' ? '1px solid #BFC7BA' : 0,
  };
  const halves =
    kind === 'AB'
      ? [
          { c: HALF.S, t: 'A #44' },
          { c: HALF.S, t: 'B #45' },
        ]
      : kind === 'F'
        ? [
            { c: HALF.F, t: 'A' },
            { c: HALF.F, t: 'B' },
          ]
        : [{ c: HALF[kind], t: label ?? '' }];
  return (
    <span className="au-mini-table">
      <span className="au-mini-table__num">{num}</span>
      <span className="au-mini-table__chairs">
        {chairs.map((c) => (
          <span key={c} className="au-mini-table__chair" style={chairStyle} />
        ))}
      </span>
      <span className="au-mini-table__body">
        {halves.map((h) => (
          <span key={h.t} className="au-mini-table__half" style={{ background: h.c[0], color: h.c[1] }}>
            {h.t}
          </span>
        ))}
      </span>
      <span className="au-mini-table__chairs au-mini-table__chairs--bottom">
        {chairs.map((c) => (
          <span key={c} className="au-mini-table__chair" style={chairStyle} />
        ))}
      </span>
      {next && <span className="au-mini-table__next">NEXT</span>}
    </span>
  );
}

function Hero() {
  return (
    <section className="au-hero" aria-label="About Arya Bhavan Queue">
      <div className="au-hero__brand">
        <span className="au-hero__tile" aria-hidden="true">
          <BrandIcon />
        </span>
        <span>
          <span className="au-hero__name">Arya Bhavan</span>
          <span className="au-hero__sub">Queue &amp; seating</span>
        </span>
      </div>
      <div className="au-hero__copy">
        <h2 className="au-hero__headline">
          <span>Every token.</span>
          <span>Every table.</span>
          <span className="au-accent">One calm screen.</span>
        </h2>
        <span className="au-hero__lede">
          WhatsApp, walk-in and paper tokens in one fair queue. The system suggests a table; your team always confirms.
        </span>
      </div>
      <div className="au-scene" aria-hidden="true">
        <div className="au-window">
          <div className="au-window__bar">
            <span className="au-window__dots">
              <span />
              <span />
              <span />
            </span>
            Host screen
            <span className="au-window__live">Live</span>
            <span className="au-window__walkin">+ Walk-in</span>
          </div>
          <div className="au-window__body">
            <div className="au-mini-queue">
              Waiting · 9
              {SCENE_QUEUE.map((q) => (
                <span key={q.n} className="au-mini-row">
                  <span className="au-mini-row__n">{q.n}</span>
                  <span className="au-mini-row__text">
                    <span className="au-mini-row__name">{q.name}</span>
                    <span className="au-mini-row__meta">{q.meta}</span>
                  </span>
                  <span className="au-mini-row__mins">{q.mins}</span>
                </span>
              ))}
            </div>
            <div className="au-mini-floor">
              {SCENE_TABLES.map((t) => (
                <SceneTable key={t.num} {...t} />
              ))}
            </div>
          </div>
        </div>
        <div className="au-rise">
          <span className="au-rise__text">
            <span className="au-rise__label">Ready to seat</span>
            <span className="au-rise__value">
              52 + 56 <span>→ Table 5</span>
            </span>
          </span>
          <span className="au-rise__button">Assign table</span>
        </div>
      </div>
    </section>
  );
}

/** The sign-in page frame: hero, then the form with the staff-only footer. */
export function AuthLayout({ children, showHelp = false }: { children: ReactNode; showHelp?: boolean }) {
  return (
    <div className="au-page">
      <Hero />
      <section className="au-form-side" aria-label="Sign in">
        {showHelp && (
          <div className="au-form-side__top">
            Trouble signing in?&nbsp;<b>Ask an admin</b>
          </div>
        )}
        <div className="au-form-side__center">
          <div className="au-form-side__inner">{children}</div>
        </div>
        <div className="au-footer">
          <span>Arya Bhavan Queue · staff only</span>
          <span>Sessions end after 12 hours</span>
        </div>
      </section>
    </div>
  );
}

/** Title, subtitle and the error / wait message, above the form. */
export function AuthCard({
  title,
  subtitle,
  error,
  wait,
  children,
}: {
  title: string;
  subtitle: string;
  error?: string | null;
  wait?: string | null;
  children: ReactNode;
}) {
  return (
    <div className="au-card">
      <div className="au-card__head">
        <h1 className="au-card__title">{title}</h1>
        <span className="au-card__subtitle">{subtitle}</span>
      </div>
      {error && (
        <div role="alert" className="ab-banner ab-banner--error">
          <AlertIcon />
          <span>{error}</span>
        </div>
      )}
      {wait && (
        <div role="alert" className="ab-banner ab-banner--warn">
          <ClockIcon />
          <span>{wait}</span>
        </div>
      )}
      {children}
    </div>
  );
}

/** A 56px field with a leading icon; password fields get a show/hide button. */
export function IconField({
  id,
  icon,
  invalid,
  password = false,
  ...input
}: { id: string; icon: ReactNode; invalid?: boolean; password?: boolean } & InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  return (
    <div className="au-field" data-invalid={invalid ? 'true' : undefined}>
      <span className="au-field__icon">{icon}</span>
      <input id={id} aria-invalid={invalid || undefined} {...input} type={password ? (show ? 'text' : 'password') : input.type} />
      {password && (
        <button type="button" className="au-eye" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} onClick={() => setShow(!show)}>
          {show ? <EyeOffIcon /> : <EyeIcon />}
        </button>
      )}
    </div>
  );
}

/** A plain 52px field with its label above (forgot, reset and first sign-in forms). */
export function PlainField({
  label,
  help,
  invalid,
  ...input
}: { label: string; help?: string; invalid?: boolean } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div className="au-field-group">
      <label htmlFor={id} style={{ fontSize: 14, fontWeight: 700 }}>
        {label}
      </label>
      <span className="au-field au-field--plain" data-invalid={invalid ? 'true' : undefined}>
        <input id={id} aria-invalid={invalid || undefined} aria-describedby={help ? `${id}-help` : undefined} {...input} />
      </span>
      {help && (
        <span id={`${id}-help`} className="au-help">
          {help}
        </span>
      )}
    </div>
  );
}

/** "At least 8 characters (N so far)", turning green at 8. */
export function LengthHint({ length }: { length: number }) {
  const ok = length >= 8;
  return (
    <div className="au-length" data-ok={ok ? 'true' : undefined} aria-live="polite">
      <span className="au-length__dot" aria-hidden="true">
        <CheckIcon size={11} strokeWidth={3} />
      </span>
      At least 8 characters ({length} so far)
    </div>
  );
}

/** Green confirmation box (link sent, password changed). */
export function AuthStatus({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="au-status">
      <span className="au-status__icon" aria-hidden="true">
        <CheckIcon />
      </span>
      <span>{children}</span>
    </div>
  );
}
