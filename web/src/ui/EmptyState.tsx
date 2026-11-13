import type { ReactNode } from 'react';

const ICONS: Record<'table' | 'list' | 'clock' | 'search', ReactNode> = {
  table: (
    <>
      <rect x="3" y="8" width="8" height="8" rx="2" />
      <rect x="14" y="6" width="7" height="12" rx="2" />
      <path d="M5 5.5h4M5 18.5h4" />
    </>
  ),
  list: (
    <>
      <path d="M9 6h11M9 12h11M9 18h11" />
      <circle cx="4.5" cy="6" r="1" />
      <circle cx="4.5" cy="12" r="1" />
      <circle cx="4.5" cy="18" r="1" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </>
  ),
};

/** The approved empty state: a soft icon tile, a short title, one line of help and an optional action. */
export function EmptyState({
  icon = 'list',
  title,
  text,
  action,
  compact = false,
}: {
  icon?: keyof typeof ICONS;
  title: string;
  text?: string;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={`ab-emptystate${compact ? ' ab-emptystate--compact' : ''}`}>
      <span className="ab-emptystate__icon" aria-hidden="true">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          {ICONS[icon]}
        </svg>
      </span>
      <span className="ab-emptystate__title">{title}</span>
      {text && <span className="ab-emptystate__text">{text}</span>}
      {action}
    </div>
  );
}
