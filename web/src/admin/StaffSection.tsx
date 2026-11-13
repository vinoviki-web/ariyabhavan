import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { api, type StaffMember, type User } from '../api';
import { useRun } from '../floor/actions';
import { PlusIcon } from '../ui/icons';
import { AdminDialog, SectionHead } from './ui';

const ROLE_TEXT = {
  STAFF: ['Staff', 'Runs the queue and floor: walk-ins, paper tokens, tables.'],
  ADMIN: ['Admin', 'Everything staff do, plus the Admin area and unlocking tables.'],
} as const;
const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());
const initial = (n: string) => n.trim().charAt(0).toUpperCase() || '?';
const added = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

function AddDialog({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const run = useRun();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'STAFF' | 'ADMIN'>('STAFF');
  const [password, setPassword] = useState('');
  const [tried, setTried] = useState(false);
  const bad = { name: !name.trim(), email: !emailOk(email), pass: password.length < 8 };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (bad.name || bad.email || bad.pass) return;
    if (await run(() => api.createStaff({ name, email, role, temporaryPassword: password }), `${name} added. Give them the temporary password in person.`)) {
      setName('');
      setEmail('');
      setPassword('');
      setRole('STAFF');
      setTried(false);
      onClose();
    }
  };
  return (
    <AdminDialog
      opened={opened}
      onClose={onClose}
      title="Add a staff member"
      width={480}
      as="form"
      onSubmit={submit}
      action={
        <button type="submit" className="ab-btn ab-btn--primary ad-dialog__go">
          Add staff member
        </button>
      }
    >
      <span className="ad-muted" style={{ fontSize: 13 }}>
        They sign in with their email and must choose a new password the first time.
      </span>
      <label className="ad-field ad-label" style={{ fontSize: 13.5 }}>
        Name
        <input className={`ad-input${tried && bad.name ? ' is-bad' : ''}`} type="text" maxLength={80} value={name} onChange={(e) => setName(e.currentTarget.value)} data-autofocus />
        {tried && bad.name && <span className="ad-error">Enter their name.</span>}
      </label>
      <label className="ad-field ad-label" style={{ fontSize: 13.5 }}>
        Email (used to sign in)
        <input className={`ad-input${tried && bad.email ? ' is-bad' : ''}`} type="email" value={email} onChange={(e) => setEmail(e.currentTarget.value)} />
        {tried && bad.email && <span className="ad-error">Enter a valid email address.</span>}
      </label>
      <fieldset className="ad-field" style={{ margin: 0, padding: 0, border: 0 }}>
        <legend className="ad-label" style={{ fontSize: 13.5, padding: 0, marginBottom: 6 }}>
          Role
        </legend>
        <div className="wi-seg pp-seg2">
          {(['STAFF', 'ADMIN'] as const).map((r) => (
            <button key={r} type="button" aria-pressed={role === r} onClick={() => setRole(r)}>
              {ROLE_TEXT[r][0]}
            </button>
          ))}
        </div>
        <span className="ad-muted" style={{ fontSize: 12 }}>
          {ROLE_TEXT[role][1]}
        </span>
      </fieldset>
      <label className="ad-field ad-label" style={{ fontSize: 13.5 }}>
        Temporary password
        <input className={`ad-input${tried && bad.pass ? ' is-bad' : ''}`} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.currentTarget.value)} />
        {tried && bad.pass && <span className="ad-error">At least 8 characters.</span>}
        <span className="ad-muted" style={{ fontSize: 12, fontWeight: 500 }}>
          At least 8 characters. Give it to them in person.
        </span>
      </label>
    </AdminDialog>
  );
}

function ResetDialog({ member, onClose }: { member: StaffMember | null; onClose: () => void }) {
  const run = useRun();
  const [password, setPassword] = useState('');
  const [tried, setTried] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!member || password.length < 8) return;
    if (await run(() => api.resetStaffPassword(member.id, password), `Temporary password set. ${member.name} is signed out everywhere.`)) {
      setPassword('');
      setTried(false);
      onClose();
    }
  };
  return (
    <AdminDialog
      opened={!!member}
      onClose={onClose}
      title={`Reset password for ${member?.name ?? ''}`}
      as="form"
      onSubmit={submit}
      action={
        <button type="submit" className="ab-btn ab-btn--primary ad-dialog__go">
          Set temporary password
        </button>
      }
    >
      <span className="ad-text">They are signed out everywhere and must choose a new password when they next sign in.</span>
      <label className="ad-field ad-label" style={{ fontSize: 13.5 }}>
        Temporary password
        <input className={`ad-input${tried && password.length < 8 ? ' is-bad' : ''}`} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.currentTarget.value)} data-autofocus />
        {tried && password.length < 8 && <span className="ad-error">At least 8 characters.</span>}
      </label>
    </AdminDialog>
  );
}

/** 2 · Staff management: same staff calls as before; the name can now be edited (the API already allowed it). */
export function StaffSection({ me }: { me: User }) {
  const run = useRun();
  const staff = useQuery({ queryKey: ['admin', 'staff'], queryFn: async () => (await api.staff()).staff });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [resetting, setResetting] = useState<StaffMember | null>(null);
  const [deactivating, setDeactivating] = useState<StaffMember | null>(null);
  const [editName, setEditName] = useState('');
  const list = staff.data ?? [];
  const sel = list.find((m) => m.id === selectedId) ?? list.find((m) => m.id === me.id) ?? list[0];
  useEffect(() => setEditName(sel?.name ?? ''), [sel?.id, sel?.name]);
  const refresh = () => void staff.refetch();
  const isMe = sel?.id === me.id;

  return (
    <>
      <SectionHead
        title="Staff management"
        desc="Everyone has their own login. Deactivated people are signed out at once."
        action={
          <button type="button" className="ab-btn ab-btn--primary ad-btn" onClick={() => setAdding(true)}>
            <PlusIcon />
            Add staff
          </button>
        }
      />
      <div className="ad-layout" style={{ gap: 18 }}>
        <section className="ad-card" aria-label="Staff list" style={{ flex: '999 1 420px', minWidth: 0 }}>
          {list.map((m) => (
            <button key={m.id} type="button" className={`ad-person${m.active ? '' : ' ad-person--off'}`} aria-pressed={sel?.id === m.id} onClick={() => setSelectedId(m.id)}>
              <span className="ad-avatar" aria-hidden="true">
                {initial(m.name)}
              </span>
              <span className="ad-person__text">
                <span className="ad-person__name">
                  {m.name}
                  {m.id === me.id && <span> (you)</span>}
                </span>
                <span className="ad-person__email">{m.email}</span>
              </span>
              <span className={`ad-role${m.role === 'ADMIN' ? ' ad-role--admin' : ''}`}>{m.role === 'ADMIN' ? 'Admin' : 'Staff'}</span>
              {!m.active ? (
                <span className="ad-acct ad-acct--off">Deactivated</span>
              ) : m.mustChangePassword ? (
                <span className="ad-acct ad-acct--must">Must set password</span>
              ) : (
                <span className="ad-acct ad-acct--on">Active</span>
              )}
            </button>
          ))}
        </section>
        {sel && (
          <aside className="ad-card" aria-labelledby="as-detail" style={{ flex: '1 1 320px', minWidth: 0 }}>
            <div className="ad-card__head" style={{ borderBottom: '1px solid var(--ab-track)', paddingBottom: 14, justifyContent: 'flex-start' }}>
              <span className="ad-avatar" aria-hidden="true" style={{ width: 48, height: 48, fontSize: 18 }}>
                {initial(sel.name)}
              </span>
              <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                <h3 id="as-detail" className="ad-card__title" style={{ fontSize: 18 }}>
                  {sel.name}
                  {isMe ? ' (you)' : ''}
                </h3>
                <span className="ad-muted">Added {added(sel.createdAt)}</span>
              </span>
            </div>
            <div className="ad-card__body" style={{ gap: 16 }}>
              <div className="ad-field" style={{ gap: 6 }}>
                <label htmlFor="as-name" className="ad-label" style={{ fontSize: 13.5 }}>
                  Name
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input id="as-name" className="ad-input" style={{ flex: 1, height: 46, fontSize: 15 }} type="text" maxLength={80} value={editName} onChange={(e) => setEditName(e.currentTarget.value)} />
                  {editName.trim() && editName !== sel.name && (
                    <button type="button" className="ab-btn ab-btn--primary ad-btn" onClick={async () => (await run(() => api.updateStaff(sel.id, { name: editName.trim() }), 'Name saved.')) && refresh()}>
                      Save
                    </button>
                  )}
                </div>
              </div>
              <div className="ad-field" style={{ gap: 4 }}>
                <span className="ad-label" style={{ fontSize: 13.5 }}>
                  Email (sign-in)
                </span>
                <span style={{ fontSize: 14, overflowWrap: 'anywhere' }}>{sel.email}</span>
                <span className="ad-muted" style={{ fontSize: 12 }}>
                  The sign-in email can't be changed.
                </span>
              </div>
              <fieldset className="ad-field" style={{ margin: 0, padding: 0, border: 0 }}>
                <legend className="ad-label" style={{ fontSize: 13.5, padding: 0, marginBottom: 6 }}>
                  Role
                </legend>
                {(['STAFF', 'ADMIN'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    className="ad-choice"
                    aria-pressed={sel.role === r}
                    disabled={isMe}
                    onClick={async () => {
                      if (sel.role === r) return;
                      if (await run(() => api.updateStaff(sel.id, { role: r }), `${sel.name} is now ${r === 'ADMIN' ? 'an admin' : 'staff'}.`)) refresh();
                    }}
                  >
                    <b>{ROLE_TEXT[r][0]}</b>
                    <span>{ROLE_TEXT[r][1]}</span>
                  </button>
                ))}
                {isMe && (
                  <span className="ad-muted" style={{ fontSize: 12 }}>
                    You can't change your own role or deactivate yourself.
                  </span>
                )}
                <span className="ad-muted" style={{ fontSize: 12 }}>
                  There must always be at least one active admin.
                </span>
              </fieldset>
              <div className="ad-field" style={{ gap: 4 }}>
                <span className="ad-label" style={{ fontSize: 13.5 }}>
                  Account status
                </span>
                <span style={{ fontSize: 14, fontWeight: 600 }}>{!sel.active ? 'Deactivated' : sel.mustChangePassword ? 'Active · must set a new password' : 'Active'}</span>
                <span className="ad-muted" style={{ fontSize: 12 }}>
                  {!sel.active ? 'Cannot sign in.' : sel.mustChangePassword ? 'They sign in with the temporary password, then choose their own.' : 'Can sign in.'}
                </span>
              </div>
            </div>
            <div className="ad-card__foot" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <button type="button" className="ab-btn ad-btn" onClick={() => setResetting(sel)}>
                Reset password…
              </button>
              {sel.active && !isMe && (
                <button type="button" className="ab-btn ad-btn ad-btn--danger-ghost" onClick={() => setDeactivating(sel)}>
                  Deactivate…
                </button>
              )}
              {!sel.active && (
                <button type="button" className="ab-btn ab-btn--primary ad-btn" onClick={async () => (await run(() => api.updateStaff(sel.id, { active: true }), `${sel.name} can sign in again.`)) && refresh()}>
                  Reactivate
                </button>
              )}
            </div>
          </aside>
        )}
      </div>
      <AddDialog
        opened={adding}
        onClose={() => {
          setAdding(false);
          refresh();
        }}
      />
      <ResetDialog
        member={resetting}
        onClose={() => {
          setResetting(null);
          refresh();
        }}
      />
      <AdminDialog
        opened={!!deactivating}
        onClose={() => setDeactivating(null)}
        title={`Deactivate ${deactivating?.name ?? ''}?`}
        action={
          <button
            type="button"
            className="ab-btn ad-btn--danger ad-dialog__go"
            onClick={async () => {
              const m = deactivating!;
              setDeactivating(null);
              if (await run(() => api.updateStaff(m.id, { active: false }), `${m.name} is deactivated and signed out.`)) refresh();
            }}
          >
            Deactivate
          </button>
        }
      >
        <span className="ad-text">They are signed out now and cannot sign in until an admin reactivates them. Their past actions stay in the audit log.</span>
      </AdminDialog>
    </>
  );
}
