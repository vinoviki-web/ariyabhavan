import { describe, expect, it } from 'vitest';
import { allowedPage, hashQuery, hrefFor, navItems, parseHash, queueSearchHref } from './routes';

describe('parseHash', () => {
  it('reads known pages', () => {
    expect(parseHash('#/paper')).toBe('paper');
    expect(parseHash('#/admin')).toBe('admin');
    expect(parseHash('#/simulator')).toBe('simulator');
    expect(parseHash('#/admin/staff')).toBe('admin');
  });
  it('reads the queue search text', () => {
    expect(parseHash('#/queue?q=54')).toBe('queue');
    expect(hashQuery('#/queue?q=90000%2000054')).toBe('90000 00054');
    expect(hashQuery('#/queue')).toBe('');
    expect(queueSearchHref(' 54 ')).toBe('#/queue?q=54');
    expect(queueSearchHref('')).toBe('#/queue');
  });
  it('falls back to the dashboard', () => {
    expect(parseHash('')).toBe('dashboard');
    expect(parseHash('#/')).toBe('dashboard');
    expect(parseHash('#/nope')).toBe('dashboard');
  });
  it('round-trips with hrefFor', () => {
    for (const p of ['dashboard', 'queue', 'floor', 'paper', 'simulator', 'admin'] as const) expect(parseHash(hrefFor(p))).toBe(p);
  });
});

describe('allowedPage', () => {
  it('keeps Admin for admins only', () => {
    expect(allowedPage('admin', 'ADMIN', 'simulator')).toBe('admin');
    expect(allowedPage('admin', 'STAFF', 'simulator')).toBe('dashboard');
  });
  it('hides the simulator with real WhatsApp', () => {
    expect(allowedPage('simulator', 'STAFF', 'meta')).toBe('dashboard');
    expect(allowedPage('simulator', 'STAFF', 'simulator')).toBe('simulator');
  });
});

describe('navItems', () => {
  it('shows staff the service pages and no Admin', () => {
    expect(navItems('STAFF', 'meta').map((i) => i.page)).toEqual(['dashboard', 'queue', 'floor', 'paper']);
  });
  it('shows admins Admin, and the simulator only in simulator mode', () => {
    expect(navItems('ADMIN', 'simulator').map((i) => i.page)).toEqual(['dashboard', 'queue', 'floor', 'paper', 'simulator', 'admin']);
    expect(navItems('ADMIN', undefined).map((i) => i.page)).toEqual(['dashboard', 'queue', 'floor', 'paper', 'admin']);
  });
});
