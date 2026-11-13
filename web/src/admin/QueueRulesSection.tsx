import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api';
import { askReason, toastProblem, useRun } from '../floor/actions';
import { LockIcon } from '../ui/icons';
import { AdminDialog, SectionHead } from './ui';

// Unchanged from the old Restaurant tab (they go into the audit log).
const EMERGENCY_REASONS = ['Power cut', 'Kitchen problem', 'Safety issue', 'Staff shortage'];

/** 4 · Queue rules: open / closed / emergency, table sharing, and the built-in rules (read only). */
export function QueueRulesSection() {
  const run = useRun();
  const settings = useQuery({ queryKey: ['admin', 'settings'], queryFn: async () => (await api.settings()).settings });
  const [dialog, setDialog] = useState<'close' | 'reopen' | null>(null);
  const s = settings.data;
  if (!s) return null;
  const refresh = () => void settings.refetch();
  const mode = s.operatingMode;

  const emergency = async () => {
    const reason = await askReason('Start emergency closure?', EMERGENCY_REASONS, {
      text: 'No new tokens. Every WhatsApp customer in the queue gets the emergency message. Tokens and tables stay as they are.',
      go: 'Start emergency closure',
      tone: 'danger',
    });
    if (!reason) return;
    let notified = 0;
    if (
      await run(async () => {
        notified = (await api.startEmergency(reason)).notified;
      })
    ) {
      refresh();
      toastProblem(
        'Emergency closure is on',
        `${notified} WhatsApp customer(s) were told. Tokens and tables are unchanged; handle them at the entrance.`,
        false,
      );
    }
  };

  return (
    <>
      <SectionHead title="Queue rules" desc="Whether the queue takes new tokens, and table sharing. How the queue is ordered is built in and shown below." />

      <section className="ad-card" aria-labelledby="aq-status">
        <div className="ad-card__head">
          <h3 id="aq-status" className="ad-card__title">
            New tokens
          </h3>
          {mode === 'OPEN' && <span className="ad-status ad-status--open">Open · taking new tokens</span>}
          {mode === 'CLOSED' && <span className="ad-status ad-status--warn">Queue closed · no new tokens</span>}
          {mode === 'EMERGENCY' && <span className="ad-status ad-status--danger">Emergency closure</span>}
        </div>
        <div className="ad-card__body" style={{ paddingTop: 0 }}>
          {mode === 'EMERGENCY' ? (
            <>
              <div className="ab-banner ab-banner--error">
                <span>
                  <b>No new tokens are being taken.</b> Existing tokens and tables are kept as they were. Check the queue and floor, then reopen.
                </span>
              </div>
              <div>
                <button type="button" className="ab-btn ab-btn--primary ad-btn" onClick={() => setDialog('reopen')}>
                  Reopen restaurant…
                </button>
              </div>
            </>
          ) : (
            <>
              <span className="ad-text">Closing the queue stops new tokens from WhatsApp and walk-ins. People already waiting stay until they are served or cancelled.</span>
              <div className="ad-btn-row">
                {mode === 'OPEN' ? (
                  <button type="button" className="ab-btn ad-btn ad-btn--warn" onClick={() => setDialog('close')}>
                    Close queue to new tokens…
                  </button>
                ) : (
                  <button type="button" className="ab-btn ab-btn--primary ad-btn" onClick={async () => (await run(() => api.openQueue(), 'Queue open. New tokens can be given.')) && refresh()}>
                    Open queue
                  </button>
                )}
                <button type="button" className="ab-btn ad-btn ad-btn--danger-ghost" onClick={emergency}>
                  Emergency closure…
                </button>
              </div>
            </>
          )}
        </div>
      </section>

      <section className="ad-card" aria-labelledby="aq-share">
        <div className="ad-card__body" style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <h3 id="aq-share" className="ad-card__title">
              Table sharing
            </h3>
            <span className="ad-muted" style={{ fontSize: 13 }}>
              When off, every party gets a table of its own and the sharing question is not asked. Applies to all tables.
            </span>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={s.sharingEnabled}
            aria-label="Table sharing"
            className="ad-switch"
            onClick={async () => {
              const on = !s.sharingEnabled;
              if (await run(() => api.updateSettings({ sharingEnabled: on }), on ? 'Sharing switched on.' : 'Sharing switched off. New groups are not asked about sharing.')) refresh();
            }}
          >
            <span aria-hidden="true" />
          </button>
        </div>
      </section>

      <section className="ad-card">
        <div className="ad-card__body" style={{ gap: 3 }}>
          <span style={{ fontSize: 15, fontWeight: 800 }}>
            WhatsApp token hours · {s.openingHours.open}–{s.openingHours.close}
          </span>
          <span className="ad-muted">
            Same as the opening hours. Changed in <a href="#/admin/restaurant">Restaurant settings</a>.
          </span>
        </div>
      </section>

      <section className="ad-rules" aria-labelledby="aq-fixed">
        <div className="ad-head__row" style={{ justifyContent: 'space-between' }}>
          <h3 id="aq-fixed" className="ad-card__title">
            Built-in queue rules
          </h3>
          <span className="ad-readonly">
            <LockIcon size={12} strokeWidth={2.4} />
            Read only
          </span>
        </div>
        <ol>
          <li>Everyone waits in the order they joined. Paper tokens are placed by the time the customer really came.</li>
          <li>Only groups of 1–3 can share a table, each on its own side. Groups of 4 or more get a whole table.</li>
          <li>Groups of 7 or more are never suggested. Staff hold or join tables for them by hand.</li>
          <li>Staff confirm every suggestion. Skipping one needs a reason.</li>
          <li>WhatsApp customers get a position update when they reach 5th, 3rd and 1st.</li>
        </ol>
        <span className="ad-muted" style={{ fontSize: 12 }}>
          These are part of the seating engine, not settings. They can't be changed here.
        </span>
      </section>

      <AdminDialog
        opened={dialog === 'close'}
        onClose={() => setDialog(null)}
        title="Close the queue to new tokens?"
        action={
          <button
            type="button"
            className="ab-btn ad-dialog__go"
            style={{ border: 0, background: '#7a5410', color: '#fff', fontWeight: 700 }}
            onClick={async () => {
              setDialog(null);
              if (await run(() => api.closeQueue(), 'Queue closed to new tokens. People already waiting are still served.')) refresh();
            }}
          >
            Close the queue
          </button>
        }
      >
        <span className="ad-text">WhatsApp and walk-in registration stop. The people waiting stay in the queue and are served as usual.</span>
      </AdminDialog>
      <AdminDialog
        opened={dialog === 'reopen'}
        onClose={() => setDialog(null)}
        title="Reopen the restaurant?"
        action={
          <button
            type="button"
            className="ab-btn ab-btn--primary ad-dialog__go"
            onClick={async () => {
              setDialog(null);
              if (await run(() => api.reopen(), 'Restaurant reopened. New registrations have started again.')) refresh();
            }}
          >
            Reopen
          </button>
        }
      >
        <span className="ad-text">New registrations start again. The existing queue is unchanged.</span>
      </AdminDialog>
    </>
  );
}
