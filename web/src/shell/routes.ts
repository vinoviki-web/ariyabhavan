import type { User } from '../api';

/**
 * Pages reachable from the app shell, kept in the URL hash (#/paper) so a reload
 * stays on the same page. No router library: a handful of fixed pages (decision D6).
 */
export type Page = 'dashboard' | 'queue' | 'floor' | 'paper' | 'simulator' | 'admin';

const PAGES: readonly Page[] = ['dashboard', 'queue', 'floor', 'paper', 'simulator', 'admin'];

export function parseHash(hash: string): Page {
  const name = hash.replace(/^#\/?/, '').split(/[/?]/)[0] ?? '';
  return (PAGES as readonly string[]).includes(name) ? (name as Page) : 'dashboard';
}

export const hrefFor = (page: Page) => (page === 'dashboard' ? '#/' : `#/${page}`);

/** The search text in "#/queue?q=54", if any. */
export function hashQuery(hash: string): string {
  const i = hash.indexOf('?');
  return i < 0 ? '' : (new URLSearchParams(hash.slice(i + 1)).get('q') ?? '');
}

export const queueSearchHref = (q: string) => (q.trim() ? `#/queue?q=${encodeURIComponent(q.trim())}` : '#/queue');

export type WhatsAppMode = 'simulator' | 'meta' | undefined;

/**
 * Which page is actually shown: admins only for Admin, and the simulator only while
 * real WhatsApp is off (as the old host-screen button did). Anything else falls back
 * to the dashboard.
 */
export function allowedPage(page: Page, role: User['role'], whatsappMode: WhatsAppMode): Page {
  if (page === 'admin' && role !== 'ADMIN') return 'dashboard';
  if (page === 'simulator' && whatsappMode === 'meta') return 'dashboard';
  return page;
}

export type NavItem = { page: Page; label: string; group: 'service' | 'manage' };

/** Navigation entries for this user. The simulator shows only once we know WhatsApp is in simulator mode. */
export function navItems(role: User['role'], whatsappMode: WhatsAppMode): NavItem[] {
  const items: NavItem[] = [
    { page: 'dashboard', label: 'Dashboard', group: 'service' },
    { page: 'queue', label: 'Queue', group: 'service' },
    { page: 'floor', label: 'Floor plan', group: 'service' },
    { page: 'paper', label: 'Paper tokens', group: 'service' },
  ];
  if (whatsappMode === 'simulator') items.push({ page: 'simulator', label: 'WhatsApp simulator', group: 'manage' });
  if (role === 'ADMIN') items.push({ page: 'admin', label: 'Admin', group: 'manage' });
  return items;
}
