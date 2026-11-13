import { Drawer, Menu } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { api, type User } from '../api';
import { AdminIcon, BrandIcon, ChatIcon, DashboardIcon, FloorIcon, MenuIcon, PaperIcon, QueueIcon, SignOutIcon } from '../ui/icons';
import { hashQuery, hrefFor, navItems, parseHash, type NavItem, type Page, type WhatsAppMode } from './routes';

/** A page can put a short live status in the phone header ("Live · queue open · sharing on"). */
export type ShellStatus = { text: string; offline: boolean } | null;
const StatusContext = createContext<(s: ShellStatus) => void>(() => {});

export function useShellStatus(status: ShellStatus) {
  const set = useContext(StatusContext);
  const key = status ? `${status.offline}:${status.text}` : '';
  useEffect(() => {
    set(status);
    return () => set(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, set]);
}

const subscribe = (onChange: () => void) => {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
};

/** The page named in the URL hash, re-rendering when it changes. */
export function useHashPage(): Page {
  return useSyncExternalStore(subscribe, () => parseHash(window.location.hash));
}

/** The "?q=" search text in the hash ("#/queue?q=54"). */
export function useHashQuery(): string {
  return useSyncExternalStore(subscribe, () => hashQuery(window.location.hash));
}

/**
 * WhatsApp mode from the floor data, for the simulator entry. A plain fetch, no
 * live connection: the shell must never count as a staff screen (Q66), so it
 * does not use useFloor. Only the pages themselves do.
 */
function useShellFloor() {
  return useQuery({ queryKey: ['floor'], queryFn: api.floor, staleTime: Infinity, refetchOnWindowFocus: false });
}

export function useWhatsAppMode(): WhatsAppMode {
  return useShellFloor().data?.whatsappMode;
}

/**
 * Waiting count for the sidebar badge. Only shown while the floor data is fresh, which it is
 * on the live pages (they refetch); on other pages the badge hides rather than show an old number.
 */
function useWaitingCount(): number | null {
  const floor = useShellFloor();
  const fresh = floor.data && Date.now() - floor.dataUpdatedAt < 60_000;
  return fresh ? floor.data!.queue.length : null;
}

const ICONS: Record<Page, () => ReactNode> = {
  dashboard: () => <DashboardIcon />,
  queue: () => <QueueIcon />,
  floor: () => <FloorIcon />,
  paper: () => <PaperIcon />,
  simulator: () => <ChatIcon />,
  admin: () => <AdminIcon />,
};
const RAIL_LABEL: Record<Page, string> = { dashboard: 'Host', queue: 'Queue', floor: 'Floor', paper: 'Paper', simulator: 'Simulator', admin: 'Admin' };

const roleLabel = (u: User) => (u.role === 'ADMIN' ? 'Admin' : 'Staff');
const initial = (u: User) => u.name.trim().charAt(0).toUpperCase() || '?';

function NavLink({ item, active, count, onNavigate }: { item: NavItem; active: boolean; count: number | null; onNavigate?: () => void }) {
  return (
    <a href={hrefFor(item.page)} className="ab-nav-item" aria-current={active ? 'page' : undefined} onClick={onNavigate}>
      {ICONS[item.page]()}
      <span className="ab-nav-item__label">{item.label}</span>
      {item.page === 'queue' && count !== null && (
        <span className="ab-nav-item__count" aria-label={`${count} waiting`}>
          {count}
        </span>
      )}
    </a>
  );
}

function NavGroups({ items, page, onNavigate }: { items: NavItem[]; page: Page; onNavigate?: () => void }) {
  const count = useWaitingCount();
  const groups = [
    { key: 'service', label: 'SERVICE' },
    { key: 'manage', label: 'MANAGE' },
  ] as const;
  return (
    <>
      {groups.map((g) => {
        const list = items.filter((i) => i.group === g.key);
        if (list.length === 0) return null;
        return (
          <div key={g.key} className="ab-nav-group">
            <span className="ab-nav-group__label">{g.label}</span>
            {list.map((i) => (
              <NavLink key={i.page} item={i} active={i.page === page} count={count} onNavigate={onNavigate} />
            ))}
          </div>
        );
      })}
    </>
  );
}

function Brand({ status = null }: { status?: ShellStatus }) {
  return (
    <div className="ab-brand">
      <span className="ab-brand__tile" aria-hidden="true">
        <BrandIcon />
      </span>
      <span style={{ minWidth: 0 }}>
        <span className="ab-brand__name">Arya Bhavan</span>
        {status ? (
          <span className={`ab-brand__status${status.offline ? ' ab-brand__status--offline' : ''}`}>{status.text}</span>
        ) : (
          <span className="ab-brand__sub">Queue &amp; seating</span>
        )}
      </span>
    </div>
  );
}

function UserBlock({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  return (
    <div className="ab-user">
      <span className="ab-avatar" aria-hidden="true">
        {initial(user)}
      </span>
      <span className="ab-user__text">
        <span className="ab-user__name">{user.name}</span>
        <span className="ab-user__role">{roleLabel(user)}</span>
      </span>
      <button type="button" className="ab-icon-button" aria-label="Sign out" onClick={onSignOut}>
        <SignOutIcon />
      </button>
    </div>
  );
}

/**
 * The app frame from the approved design: a sidebar on desktop (≥1200px), an
 * icon rail on tablets and a header with a menu on phones. Pages render inside.
 */
export function AppShell({ user, page, onSignOut, children }: { user: User; page: Page; onSignOut: () => void; children: ReactNode }) {
  const mode = useWhatsAppMode();
  const items = navItems(user.role, mode);
  const [menuOpen, setMenuOpen] = useState(false);
  const [status, setStatus] = useState<ShellStatus>(null);
  const railItems = items.filter((i) => i.page !== 'simulator');
  const simulator = items.find((i) => i.page === 'simulator');

  return (
    <div className="ab-shell">
      <nav className="ab-sidebar" aria-label="Main">
        <Brand />
        <NavGroups items={items} page={page} />
        <UserBlock user={user} onSignOut={onSignOut} />
      </nav>

      <nav className="ab-rail" aria-label="Main">
        <span className="ab-brand__tile" aria-hidden="true">
          <BrandIcon />
        </span>
        {railItems.map((i) => (
          <a key={i.page} href={hrefFor(i.page)} className="ab-rail-item" aria-current={i.page === page ? 'page' : undefined}>
            {ICONS[i.page]()}
            {RAIL_LABEL[i.page]}
          </a>
        ))}
        <Menu position="right-end" withinPortal shadow="md" radius="lg" width={220}>
          <Menu.Target>
            <button type="button" className="ab-rail__account" aria-label={`${user.name}, account and sign out`}>
              {initial(user)}
            </button>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Label>
              {user.name} · {roleLabel(user)}
            </Menu.Label>
            {simulator && (
              <Menu.Item component="a" href={hrefFor('simulator')} leftSection={<ChatIcon size={18} />}>
                WhatsApp simulator
              </Menu.Item>
            )}
            <Menu.Item leftSection={<SignOutIcon />} onClick={onSignOut}>
              Sign out
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </nav>

      <header className="ab-mobile-header">
        <Brand status={status} />
        <a href={hrefFor('queue')} className="ab-icon-button" aria-label="Find a token or mobile number">
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
        </a>
        <button
          type="button"
          className="ab-icon-button"
          aria-label={`Menu: ${items.map((i) => i.label.toLowerCase()).join(', ')}, sign out`}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(true)}
        >
          <MenuIcon />
        </button>
      </header>
      <Drawer opened={menuOpen} onClose={() => setMenuOpen(false)} position="right" size={300} title={<Brand />} padding="md">
        <nav className="ab-menu" aria-label="Main">
          <NavGroups items={items} page={page} onNavigate={() => setMenuOpen(false)} />
          <div style={{ marginTop: 20 }}>
            <UserBlock user={user} onSignOut={onSignOut} />
          </div>
        </nav>
      </Drawer>

      <StatusContext.Provider value={setStatus}>
        <main className="ab-main">{children}</main>
      </StatusContext.Provider>
    </div>
  );
}
