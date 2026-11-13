import { NumberInput, Select } from '@mantine/core';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, type DaySummary } from '../api';
import { useRun } from '../floor/actions';
import { describeActivity } from '../floor/format';
import { EmptyState } from '../ui/EmptyState';
import { AlertIcon } from '../ui/icons';
import { AdminDialog, SectionHead } from './ui';

const ACTIONS = [
  'TOKEN_REGISTERED', 'TOKEN_REGISTERED_WHATSAPP', 'TOKEN_REGISTERED_OFFLINE', 'SUGGESTION_CONFIRMED', 'SUGGESTION_REJECTED',
  'TABLE_ALLOCATED', 'TOKEN_ARRIVED', 'TOKEN_SEATED', 'ALLOCATION_RELEASED', 'TOKEN_CANCELLED', 'TOKEN_CANCELLED_BY_CUSTOMER',
  'PARTY_CHANGED', 'TOKEN_MOVED', 'TABLE_AVAILABLE', 'TABLE_OCCUPIED_MANUALLY', 'TABLE_LOCKED', 'TABLE_UNLOCKED',
  'TABLE_HELD_FOR_GROUP', 'TABLE_HOLD_RELEASED', 'ORPHAN_RELEASED', 'CHANGE_REQUEST_APPROVED', 'CHANGE_REQUEST_DECLINED',
  'STAFF_CREATED', 'STAFF_UPDATED', 'STAFF_PASSWORD_RESET', 'SETTINGS_CHANGED', 'QUEUE_OPENED', 'QUEUE_CLOSED',
  'EMERGENCY_STARTED', 'EMERGENCY_ENDED', 'TABLE_ADDED', 'TABLE_ACTIVATED', 'TABLE_DEACTIVATED', 'DAY_CLOSED',
  'LOGIN', 'LOGIN_FAILED', 'LOGOUT', 'PASSWORD_CHANGED', 'PASSWORD_RESET_REQUESTED', 'PASSWORD_RESET_COMPLETED',
  'WHATSAPP_CONSENT_RECORDED', 'WHATSAPP_TEST_SENT', 'WHATSAPP_DELIVERY_CHANGED',
];

function Status() {
  const run = useRun();
  const conn = useQuery({ queryKey: ['admin', 'connections'], queryFn: api.connections });
  const [email, setEmail] = useState('');
  const c = conn.data;
  if (!c) return null;
  // The nightly backup runs at 23:45; allow for one missed night before warning (unchanged).
  const backupFresh = !!c.lastBackupAt && Date.now() - new Date(c.lastBackupAt).getTime() < 36 * 60 * 60 * 1000;
  return (
    <section className="ad-card" aria-labelledby="sys-status">
      <div className="ad-card__head">
        <h3 id="sys-status" className="ad-card__title">
          Operational status
        </h3>
      </div>
      <div className="ad-card__body" style={{ paddingTop: 0, gap: 0 }}>
        <div className="ad-kv">
          <span className="ad-kv__text">
            <span className="ad-kv__label">WhatsApp</span>
          </span>
          <span className={c.whatsapp === 'meta' ? 'ad-chip-ok' : 'ad-chip-muted'}>{c.whatsapp === 'meta' ? `Real WhatsApp (Meta ${c.graphVersion})` : 'Simulator only — nothing is sent'}</span>
        </div>
        <div className="ad-kv">
          <span className="ad-kv__text">
            <span className="ad-kv__label">Email (password resets)</span>
            <span className="ad-muted">Password-reset links point to {c.appUrl}</span>
          </span>
          <span className={c.mail === 'smtp' ? 'ad-chip-ok' : 'ad-chip-muted'}>{c.mail === 'smtp' ? 'Real email (SMTP)' : 'Development — shown on the Dev email page'}</span>
        </div>
        <div className="ad-kv">
          <span className="ad-kv__text">
            <span className="ad-kv__label">Last database backup</span>
            <span className="ad-muted">Runs every night. A warning shows after 36 hours without one.</span>
          </span>
          <span className={backupFresh ? 'ad-chip-ok' : 'ad-chip-bad'}>
            {c.lastBackupAt ? new Date(c.lastBackupAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'No backup yet'}
          </span>
        </div>
        {!backupFresh && (
          <div className="ab-banner ab-banner--error" style={{ marginBottom: 12 }}>
            <AlertIcon />
            <span>No backup in the last 36 hours. Check that the Mac was on overnight, or run: npm run pilot -- backup</span>
          </div>
        )}
        <div className="ad-kv">
          <form
            className="ad-field"
            style={{ width: '100%' }}
            onSubmit={(e) => {
              e.preventDefault();
              if (email) void run(() => api.testMail(email), 'Test email sent');
            }}
          >
            <label htmlFor="sys-mail" className="ad-label" style={{ fontSize: 13.5 }}>
              Send a test email to
            </label>
            <div className="ad-inline-form">
              <input id="sys-mail" className="ad-input" type="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.currentTarget.value)} />
              <button type="submit" className="ab-btn ad-btn" disabled={!email}>
                Send test
              </button>
            </div>
            <span className="ad-muted" style={{ fontSize: 12 }}>
              WhatsApp and email are switched in the settings file, not here. In development mode, emails appear on a Dev email page instead.
            </span>
          </form>
        </div>
      </div>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="ad-stat">
      <span className="ad-stat__label">{label}</span>
      <span className="ad-stat__value">{value}</span>
    </div>
  );
}

function SummaryStats({ s }: { s: DaySummary }) {
  return (
    <div className="ad-stats ab-tabular">
      <Stat label="Tokens" value={s.tokens} />
      <Stat label="Served (parties)" value={s.completed} />
      <Stat label="People served" value={s.peopleServed} />
      <Stat label="Cancelled" value={s.cancelled} />
      <Stat label="WhatsApp" value={s.whatsapp} />
      <Stat label="Walk-in" value={s.walkIn} />
      <Stat label="Paper" value={s.offline} />
    </div>
  );
}

/** End of day (Q61): resolve what's still active, then close; tomorrow starts again at token 1. Same calls as before. */
function EndOfDay() {
  const run = useRun();
  const day = useQuery({ queryKey: ['admin', 'day'], queryFn: () => api.day() });
  const [confirming, setConfirming] = useState(false);
  const d = day.data;
  if (!d) return null;
  return (
    <section className="ad-card" aria-labelledby="sys-day">
      <div className="ad-card__head">
        <h3 id="sys-day" className="ad-card__title">
          End of business day · {d.date}
        </h3>
        {d.closed && <span className="ad-chip-ok">Closed at {new Date(d.closed.closedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</span>}
      </div>
      <div className="ad-card__body" style={{ paddingTop: 0 }}>
        <SummaryStats s={d.summary} />
        {d.closed ? null : d.unresolved.length > 0 ? (
          <div className="ab-banner ab-banner--warn" style={{ flexDirection: 'column', gap: 6 }}>
            <b>{d.unresolved.length} token(s) still active</b>
            <span>Resolve these on the host screen first: seat and free their table, or cancel them.</span>
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {d.unresolved.map((t) => (
                <li key={t.id}>
                  Token {t.number} · {t.partySize} people · {t.status.toLowerCase()}
                  {t.businessDate !== d.date ? ` (from ${t.businessDate})` : ''}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <span className="ad-text">Nothing is still active. Closing records today's numbers; tomorrow starts again at token 1.</span>
        )}
        <div className="ad-btn-row">
          {!d.closed && (
            <button type="button" className="ab-btn ab-btn--primary ad-btn" disabled={d.unresolved.length > 0} onClick={() => setConfirming(true)}>
              Close the day…
            </button>
          )}
          <button type="button" className="ab-btn ad-btn" onClick={() => day.refetch()}>
            Refresh
          </button>
        </div>
      </div>
      <AdminDialog
        opened={confirming}
        onClose={() => setConfirming(false)}
        title={`Close ${d.date}?`}
        action={
          <button
            type="button"
            className="ab-btn ab-btn--primary ad-dialog__go"
            onClick={async () => {
              setConfirming(false);
              if (await run(() => api.closeDay(d.date), `${d.date} closed. Tomorrow starts again at token 1.`)) void day.refetch();
            }}
          >
            Close the day
          </button>
        }
      >
        <span className="ad-text">The day is recorded with the numbers shown. Tomorrow starts again at token 1. This can't be undone.</span>
      </AdminDialog>
    </section>
  );
}

/** Complete audit log (Q47): who did what, when, and why. Newest first. Same filters as before. */
function AuditLog() {
  const [action, setAction] = useState<string | null>(null);
  const [tokenNumber, setTokenNumber] = useState<number | string>('');
  const [actorId, setActorId] = useState<string | null>(null);
  const staff = useQuery({ queryKey: ['admin', 'staff'], queryFn: async () => (await api.staff()).staff });
  const filter = { action: action ?? undefined, tokenNumber: tokenNumber === '' ? undefined : Number(tokenNumber), actorId: actorId ?? undefined };
  const log = useInfiniteQuery({
    queryKey: ['admin', 'audit', filter],
    queryFn: ({ pageParam }) => api.audit({ ...filter, before: pageParam }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => (last.more ? last.events.at(-1)?.id : undefined),
  });
  const events = log.data?.pages.flatMap((p) => p.events) ?? [];
  return (
    <section className="ad-card" aria-labelledby="sys-audit">
      <div className="ad-card__head">
        <h3 id="sys-audit" className="ad-card__title">
          Audit log
        </h3>
      </div>
      <div className="ad-card__body" style={{ paddingTop: 0 }}>
        <div className="ad-inline-form">
          <Select label="Action" placeholder="All actions" data={ACTIONS} value={action} onChange={setAction} clearable searchable w={240} />
          <Select label="Staff member" placeholder="Everyone" data={staff.data?.map((s) => ({ value: s.id, label: s.name })) ?? []} value={actorId} onChange={setActorId} clearable w={190} />
          <NumberInput label="Token" placeholder="Any" value={tokenNumber} onChange={setTokenNumber} min={1} w={120} />
        </div>
        <ol className="ab-list" style={{ padding: 0 }}>
          {events.map((e) => (
            <li key={e.id} className="ab-qrow" style={{ minHeight: 0, padding: '10px 0', gap: 12, alignItems: 'flex-start' }}>
              <span style={{ width: 150, flexShrink: 0, fontSize: 12.5, color: 'var(--ab-text-muted)' }}>{new Date(e.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span>
              <span style={{ fontSize: 13.5, minWidth: 0 }}>
                <b>{e.actor ?? 'System / customer'}</b> {describeActivity(e.action, e.details)}
                <span style={{ display: 'block', fontSize: 10.5, color: 'var(--ab-text-muted)', fontFamily: 'ui-monospace, monospace' }}>{e.action}</span>
              </span>
            </li>
          ))}
        </ol>
        {events.length === 0 && !log.isPending && (
          <EmptyState
            icon="search"
            title="Nothing matches."
            text={action || actorId || tokenNumber !== '' ? 'Try fewer filters.' : undefined}
            action={
              action || actorId || tokenNumber !== '' ? (
                <button
                  type="button"
                  className="ab-btn ad-btn"
                  onClick={() => {
                    setAction(null);
                    setActorId(null);
                    setTokenNumber('');
                  }}
                >
                  Clear filters
                </button>
              ) : undefined
            }
          />
        )}
        {log.hasNextPage && (
          <div>
            <button type="button" className="ab-btn ad-btn" onClick={() => log.fetchNextPage()} disabled={log.isFetchingNextPage}>
              Load older
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

/** Development mode only: emails (such as password reset links) are shown here instead of being sent. */
function DevMail() {
  const mail = useQuery({ queryKey: ['admin', 'dev-mail'], queryFn: async () => (await api.devMail()).mail, refetchInterval: 5000 });
  return (
    <section className="ad-card" aria-labelledby="sys-devmail">
      <div className="ad-card__head">
        <h3 id="sys-devmail" className="ad-card__title">
          Dev email
        </h3>
        <span className="ad-chip-muted">Development mode</span>
      </div>
      <div className="ad-card__body" style={{ paddingTop: 0 }}>
        <span className="ad-muted">Emails (such as password reset links) are shown here instead of being sent.</span>
        {mail.data?.length === 0 && <span className="ad-muted">No emails yet.</span>}
        {mail.data?.map((m) => (
          <div key={m.id} className="ad-stat" style={{ gap: 4 }}>
            <span className="ad-stat__sub">
              To {m.to} · {new Date(m.createdAt).toLocaleString('en-IN')}
            </span>
            <b style={{ fontSize: 14 }}>{m.subject}</b>
            <span style={{ fontSize: 13, whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{m.body}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/** 6 · System settings: status and tests, end of day, audit log, and Dev email in development mode. */
export function SystemSection() {
  const conn = useQuery({ queryKey: ['admin', 'connections'], queryFn: api.connections });
  return (
    <>
      <SectionHead title="System settings" desc="Connections and backups, closing the business day, and the audit log." />
      <Status />
      <EndOfDay />
      <AuditLog />
      {conn.data?.mail === 'dev' && <DevMail />}
    </>
  );
}
