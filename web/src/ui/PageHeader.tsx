import type { ReactNode } from 'react';

/** h1 with a short line beside it, chips below; actions on the right (Dashboard, Queue, Floor, Paper, Admin boards). */
export function PageHeader({
  title,
  subtitle,
  chips,
  actions,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  chips?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={`ab-page-header${className ? ` ${className}` : ''}`}>
      <div className="ab-page-header__text">
        <div className="ab-page-header__title">
          <h1 className="ab-h1">{title}</h1>
          {subtitle && <span className="ab-page-header__sub">{subtitle}</span>}
        </div>
        {chips && <div className="ab-page-header__chips">{chips}</div>}
      </div>
      {actions && <div className="ab-page-header__actions">{actions}</div>}
    </header>
  );
}

export function Pill({ tone = 'neutral', children }: { tone?: 'neutral' | 'live' | 'warn' | 'danger' | 'dark'; children: ReactNode }) {
  return (
    <span className={`ab-pill${tone === 'neutral' ? '' : ` ab-pill--${tone}`}`}>
      {(tone === 'live' || tone === 'danger') && <span className="ab-pill__dot" aria-hidden="true" />}
      {children}
    </span>
  );
}
