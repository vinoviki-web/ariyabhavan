import { useSyncExternalStore } from 'react';
import type { User } from '../api';
import { PageHeader } from '../ui/PageHeader';
import './admin.css';
import { QueueRulesSection } from './QueueRulesSection';
import { ReportsTab } from './ReportsTab';
import { RestaurantSection } from './RestaurantSection';
import { StaffSection } from './StaffSection';
import { SystemSection } from './SystemSection';
import { TablesSection } from './TablesSection';
import { WhatsAppSection } from './WhatsAppSection';

type Section = 'restaurant' | 'staff' | 'tables' | 'queue' | 'whatsapp' | 'system' | 'reports';

const NAV: { key: Exclude<Section, 'reports'>; label: string; short: string; sub: string }[] = [
  { key: 'restaurant', label: 'Restaurant settings', short: 'Restaurant', sub: 'Name and opening hours' },
  { key: 'staff', label: 'Staff management', short: 'Staff', sub: 'Logins, roles, account status' },
  { key: 'tables', label: 'Table management', short: 'Tables', sub: 'Tables, seats, locks, out of use' },
  { key: 'queue', label: 'Queue rules', short: 'Queue rules', sub: 'Open, closed, emergency, sharing' },
  { key: 'whatsapp', label: 'WhatsApp settings', short: 'WhatsApp', sub: 'Registration, connection, templates' },
  { key: 'system', label: 'System settings', short: 'System', sub: 'Backups, end of day, audit log' },
];
const SECTIONS: Section[] = [...NAV.map((n) => n.key), 'reports'];

/** "#/admin/staff" → "staff"; anything else → the first section. */
export function adminSection(hash: string): Section {
  const name = hash.replace(/^#\/?/, '').split(/[?]/)[0]?.split('/')[1] ?? '';
  return (SECTIONS as string[]).includes(name) ? (name as Section) : 'restaurant';
}
const subscribe = (cb: () => void) => {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
};
const href = (s: Section) => `#/admin/${s}`;

const ChartIcon = () => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
  </svg>
);

/**
 * Admin-only area (Q47), in the approved six sections plus Reports. The server enforces admin
 * access on every action. Only Admin → Tables keeps a live connection (it counts as a staff screen).
 */
export function AdminScreen({ user }: { user: User }) {
  const section = useSyncExternalStore(subscribe, () => adminSection(window.location.hash));

  if (section === 'reports') {
    return (
      <>
        <div className="ab-page-header__text">
          <span className="ab-eyebrow">
            <a href={href('restaurant')} style={{ color: 'inherit' }}>
              Admin
            </a>{' '}
            / Reports
          </span>
          <div className="ad-head__row">
            <h1 className="ab-h1">Reports</h1>
            <span className="ad-only">ADMIN ONLY</span>
          </div>
          <span className="ad-head__desc">Day, week and month reports. Each period is saved automatically once it ends, so its figures stay final; the current period updates live.</span>
        </div>
        <ReportsTab />
      </>
    );
  }

  return (
    <>
      <PageHeader title="Settings" subtitle={`Signed in as ${user.name} (Admin)`} />
      <nav className="ad-pills" aria-label="Admin sections">
        {NAV.map((n) => (
          <a key={n.key} href={href(n.key)} className="ad-pill" aria-current={section === n.key ? 'page' : undefined}>
            {n.short}
          </a>
        ))}
        <a href={href('reports')} className="ad-pill">
          Reports
        </a>
      </nav>
      <div className="ad-layout">
        <nav className="ad-nav" aria-label="Admin sections">
          {NAV.map((n, i) => (
            <a key={n.key} href={href(n.key)} className="ad-nav__item" aria-current={section === n.key ? 'page' : undefined}>
              <span className="ad-nav__num" aria-hidden="true">
                {i + 1}
              </span>
              <span className="ad-nav__text">
                <span className="ad-nav__label">{n.label}</span>
                <span className="ad-nav__sub">{n.sub}</span>
              </span>
            </a>
          ))}
          <a href={href('reports')} className="ad-nav__item ad-nav__reports">
            <span className="ad-nav__num" aria-hidden="true">
              <ChartIcon />
            </span>
            <span className="ad-nav__text">
              <span className="ad-nav__label">Reports</span>
              <span className="ad-nav__sub">Day, week, month · PDF and Excel</span>
            </span>
          </a>
        </nav>
        <section className="ad-section" aria-live="polite">
          {section === 'restaurant' && <RestaurantSection />}
          {section === 'staff' && <StaffSection me={user} />}
          {section === 'tables' && <TablesSection />}
          {section === 'queue' && <QueueRulesSection />}
          {section === 'whatsapp' && <WhatsAppSection />}
          {section === 'system' && <SystemSection />}
        </section>
      </div>
    </>
  );
}
