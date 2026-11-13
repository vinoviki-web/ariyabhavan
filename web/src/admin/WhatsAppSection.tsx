import { Badge, SegmentedControl, Table, TagsInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api, type DeliveryPolicy, type WaLogEntry } from '../api';
import { confirmAction, useRun } from '../floor/actions';
import { timeOf } from '../floor/format';
import { AlertIcon } from '../ui/icons';
import { tenDigits } from '../walkin/logic';
import { SectionHead } from './ui';

const TEMPLATE_COLOR: Record<string, string> = { APPROVED: 'teal', PENDING: 'yellow', REJECTED: 'red', NOT_CREATED: 'gray' };
const LANGUAGE: Record<string, string> = { en: 'English', ta: 'Tamil' };

/** "+91 98765 43210" */
const showPhone = (p: string) => (p.startsWith('+91') && p.length === 13 ? `+91 ${p.slice(3, 8)} ${p.slice(8)}` : p);

/** What happened to a message, in plain words. (Unchanged.) */
function outcome(m: WaLogEntry): { label: string; color: string } {
  if (m.direction === 'IN') return { label: 'received', color: 'gray' };
  if (m.status === 'SKIPPED') {
    if (m.error === 'NOT_ON_TEST_LIST') return { label: 'held: test mode', color: 'orange' };
    if (m.error === 'OUT_OF_DATE') return { label: 'not sent: out of date', color: 'gray' };
    return { label: 'not sent: no consent / 24 h passed', color: 'gray' };
  }
  if (m.status === 'FAILED' && m.retryAt) return { label: `failed: trying again at ${timeOf(m.retryAt)}`, color: 'yellow' };
  if (m.status === 'FAILED' || m.deliveryStatus === 'failed') return { label: 'failed', color: 'red' };
  if (m.status === 'PENDING') return { label: 'waiting', color: 'yellow' };
  if (m.deliveryStatus === 'read') return { label: 'read', color: 'teal' };
  if (m.deliveryStatus === 'delivered') return { label: 'delivered', color: 'teal' };
  return { label: 'sent', color: 'blue' };
}

/**
 * Can WhatsApp customers get a token right now? If not, why, and what to do (Q56, Q66).
 * Protected panel: same reasons, wording and 15-second refresh as before. Only staff pages with a
 * live connection count as staff screens; this Admin page does not (it never opens one).
 */
function RegistrationPanel() {
  const q = useQuery({ queryKey: ['admin', 'whatsapp', 'registration'], queryFn: api.whatsappRegistration, refetchInterval: 15_000 });
  const r = q.data;
  const screens = r ? `Staff screens online: ${r.screensOnline}` : '';
  return (
    <section className="ad-card" aria-labelledby="wa-reg">
      <div className="ad-card__head">
        <h3 id="wa-reg" className="ad-card__title">
          WhatsApp registration
        </h3>
        {r && (
          <Badge variant="light" color={r.open ? 'teal' : r.reason === 'NO_STAFF_SCREEN' ? 'orange' : r.reason === 'EMERGENCY' ? 'red' : 'gray'}>
            {r.open ? 'Open' : r.reason === 'NO_STAFF_SCREEN' ? 'Paused' : 'Closed'}
          </Badge>
        )}
      </div>
      <div className="ad-card__body" style={{ paddingTop: 0 }}>
        {r && (
          <div className="ad-stats ab-tabular">
            <div className="ad-stat">
              <span className="ad-stat__label">Staff screens online</span>
              <span className="ad-stat__value">{r.screensOnline}</span>
            </div>
            <div className="ad-stat">
              <span className="ad-stat__label">Pause after</span>
              <span className="ad-stat__value">{r.graceMinutes} min</span>
              <span className="ad-stat__sub">Set in the settings file</span>
            </div>
            <div className="ad-stat">
              <span className="ad-stat__label">Token hours</span>
              <span className="ad-stat__value">
                {r.hours.open}–{r.hours.close}
              </span>
            </div>
          </div>
        )}
        {!r ? (
          <span className="ad-muted">{q.isLoading ? 'Checking…' : 'Could not check.'}</span>
        ) : r.open ? (
          <span className="ad-text">Customers can get a token on WhatsApp. {screens}.</span>
        ) : r.reason === 'NO_STAFF_SCREEN' ? (
          <div className="ab-banner ab-banner--warn">
            <AlertIcon />
            <span>
              <b>Paused: no staff screen is open.</b> No host screen has been open{r.pausedSince ? ` since ${timeOf(r.pausedSince)}` : ''}, so after {r.graceMinutes}{' '}
              minutes WhatsApp stopped giving tokens. Customers are told to register at the entrance. Open the host screen on a tablet and keep it open:
              WhatsApp registration starts again at once. (This Admin page does not count as a staff screen.)
            </span>
          </div>
        ) : r.reason === 'OUTSIDE_HOURS' ? (
          <span className="ad-text">
            Closed: outside opening hours ({r.hours.open}–{r.hours.close}). STATUS and CANCEL still work. {screens}.
          </span>
        ) : r.reason === 'EMERGENCY' ? (
          <div className="ab-banner ab-banner--error">
            <AlertIcon />
            <span>
              <b>Closed: emergency.</b> No new tokens until an admin reopens the restaurant in Admin → Queue rules.
            </span>
          </div>
        ) : (
          <span className="ad-text">Closed: the queue is closed for new tokens (reopen it in Admin → Queue rules). STATUS and CANCEL still work. {screens}.</span>
        )}
        <div className="ad-note" style={{ flexDirection: 'column', gap: 6 }}>
          <b>Screens that count</b>
          <span>The host screen (Dashboard, Queue, Floor plan), Paper tokens, Admin → Tables and the WhatsApp simulator. Not this page or the other Admin pages.</span>
          <span className="ad-muted" style={{ fontSize: 12 }}>
            Read only. Which screens count is part of the system, not a setting.
          </span>
        </div>
      </div>
    </section>
  );
}

function TestWhatsApp({ realWhatsApp }: { realWhatsApp: boolean }) {
  const run = useRun();
  const [phone, setPhone] = useState('');
  const [tried, setTried] = useState(false);
  const bad = !tenDigits(phone);
  return (
    <form
      className="ad-field"
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (!bad) void run(() => api.testWhatsApp(phone), 'Test message sent — check the phone');
      }}
      noValidate
    >
      <label htmlFor="wa-test" className="ad-label" style={{ fontSize: 13.5 }}>
        Send a test WhatsApp to
      </label>
      <div className="ad-inline-form">
        <input id="wa-test" className={`ad-input${tried && bad ? ' is-bad' : ''}`} type="tel" placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.currentTarget.value)} />
        <button type="submit" className="ab-btn ad-btn">
          Send test
        </button>
      </div>
      {tried && bad && <span className="ad-error">Enter a 10-digit Indian mobile number.</span>}
      {realWhatsApp && <span className="ad-muted">Sends Meta's ready-made “hello_world” template. With Meta's test number, the phone must be on the test recipient list.</span>}
    </form>
  );
}

function DeliveryPanel({ policy, realWhatsApp }: { policy: DeliveryPolicy; realWhatsApp: boolean }) {
  const run = useRun();
  const client = useQueryClient();
  const [mode, setMode] = useState(policy.mode);
  const [numbers, setNumbers] = useState(policy.testRecipients.map(showPhone));
  useEffect(() => {
    setMode(policy.mode);
    setNumbers(policy.testRecipients.map(showPhone));
  }, [policy]);

  const save = async () => {
    if (mode === 'LIVE' && policy.mode !== 'LIVE') {
      const ok = await confirmAction(
        'Send automatic messages to all customers?',
        'Only switch to live when: the restaurant’s own WhatsApp number is connected, the templates are approved, and staff ask every walk-in before ticking WhatsApp updates.',
        'Yes, go live',
        'red',
      );
      if (!ok) return;
    }
    if (await run(() => api.setWhatsAppDelivery({ mode, testRecipients: numbers }), mode === 'LIVE' ? 'Live: all customers' : 'Test mode saved')) {
      await client.invalidateQueries({ queryKey: ['admin', 'whatsapp'] });
    }
  };

  return (
    <section className="ad-card" aria-labelledby="wa-who">
      <div className="ad-card__head">
        <h3 id="wa-who" className="ad-card__title">
          Who gets automatic messages
        </h3>
        <Badge variant="filled" color={policy.mode === 'LIVE' ? 'red' : 'orange'}>
          {policy.mode === 'LIVE' ? 'Live: all customers' : 'Test mode'}
        </Badge>
      </div>
      <div className="ad-card__body" style={{ paddingTop: 0 }}>
        {!realWhatsApp && <span className="ad-muted">Applies once real WhatsApp is switched on. The simulator is never limited.</span>}
        <SegmentedControl
          value={mode}
          onChange={(v) => setMode(v as DeliveryPolicy['mode'])}
          data={[
            { value: 'TEST', label: 'Test: only the numbers below' },
            { value: 'LIVE', label: 'Live: all customers' },
          ]}
        />
        <TagsInput
          label="Test numbers"
          description="Your own WhatsApp, and up to 4 more. With Meta's test number, also add each one to the recipient list in the Meta app."
          placeholder="98765 43210, then Enter"
          value={numbers}
          onChange={setNumbers}
          maxTags={20}
          disabled={mode === 'LIVE'}
          clearable
        />
        <span className="ad-muted">
          <b>Consent.</b> Walk-ins only get messages when staff choose “Yes, Tamil” or “Yes, English” at registration. Customers who message first are answered within
          WhatsApp's 24-hour window; after that only approved templates are used.
        </span>
        <div>
          <button type="button" className={`ab-btn ad-btn ${mode === 'LIVE' && policy.mode !== 'LIVE' ? 'ad-btn--danger' : 'ab-btn--primary'}`} onClick={save}>
            Save
          </button>
        </div>
      </div>
    </section>
  );
}

function MessageLog() {
  const log = useQuery({ queryKey: ['admin', 'whatsapp', 'messages'], queryFn: api.whatsappMessages, refetchInterval: 10_000 });
  const messages = log.data?.messages ?? [];
  return (
    <section className="ad-card" aria-labelledby="wa-log">
      <div className="ad-card__head">
        <h3 id="wa-log" className="ad-card__title">
          Messages, newest first
        </h3>
        <span className="ad-muted">Updates every 10 seconds</span>
      </div>
      <div className="ad-card__body" style={{ paddingTop: 0 }}>
        {log.isLoading ? (
          <span className="ad-muted">Loading…</span>
        ) : messages.length === 0 ? (
          <span className="ad-muted">No messages yet.</span>
        ) : (
          <Table.ScrollContainer minWidth={640}>
            <Table verticalSpacing={4}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Time</Table.Th>
                  <Table.Th>Phone</Table.Th>
                  <Table.Th />
                  <Table.Th>Message</Table.Th>
                  <Table.Th>Result</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {messages.map((m) => {
                  const r = outcome(m);
                  return (
                    <Table.Tr key={m.id}>
                      <Table.Td style={{ fontSize: 12 }}>{timeOf(m.at)}</Table.Td>
                      <Table.Td style={{ fontSize: 12 }}>{showPhone(m.phone)}</Table.Td>
                      <Table.Td style={{ fontSize: 12, color: 'var(--ab-text-muted)' }}>{m.direction === 'IN' ? '← in' : 'out →'}</Table.Td>
                      <Table.Td maw={360} style={{ fontSize: 12 }}>
                        <span style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{m.text}</span>
                        {m.templateName && (
                          <Badge size="xs" variant="outline">
                            template: {m.templateName}
                          </Badge>
                        )}
                      </Table.Td>
                      <Table.Td>
                        <Badge size="sm" variant="light" color={r.color}>
                          {r.label}
                        </Badge>
                        {m.error && !['NOT_ON_TEST_LIST', 'NO_SERVICE_WINDOW', 'OUT_OF_DATE'].includes(m.error) && (
                          <div className="ad-error" style={{ fontSize: 12, maxWidth: 260 }}>
                            {m.error}
                          </div>
                        )}
                      </Table.Td>
                    </Table.Tr>
                  );
                })}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        )}
      </div>
    </section>
  );
}

/** 5 · WhatsApp settings: registration status, connection and test, delivery, templates, message log. Same calls as before. */
export function WhatsAppSection() {
  const overview = useQuery({ queryKey: ['admin', 'whatsapp'], queryFn: api.whatsappOverview });
  const o = overview.data;
  return (
    <>
      <SectionHead title="WhatsApp settings" desc="Registration, the connection to WhatsApp, who gets automatic messages, and every message." />
      <RegistrationPanel />
      {overview.isLoading ? (
        <span className="ad-muted">Checking WhatsApp…</span>
      ) : !o ? (
        <div role="alert" className="ab-banner ab-banner--error">
          <AlertIcon />
          <span>Could not load WhatsApp settings.</span>
        </div>
      ) : (
        <>
          <section className="ad-card" aria-labelledby="wa-conn">
            <div className="ad-card__head">
              <h3 id="wa-conn" className="ad-card__title">
                Connection
              </h3>
              <button type="button" className="ab-btn ad-small-btn" onClick={() => overview.refetch()} disabled={overview.isFetching}>
                Check again
              </button>
            </div>
            <div className="ad-card__body" style={{ paddingTop: 0 }}>
              {o.mode === 'simulator' ? (
                <span className="ad-text">
                  <span className="ad-chip-muted" style={{ marginRight: 8 }}>
                    Simulator
                  </span>
                  Nothing is sent to real phones. Real WhatsApp is switched on with WHATSAPP_MODE=meta in the settings file.
                </span>
              ) : o.account?.ok ? (
                <span className="ad-text">
                  <span className="ad-chip-ok" style={{ marginRight: 8 }}>
                    Connected
                  </span>
                  Sending from <b>{o.account.phoneNumber ?? '?'}</b> ({o.account.name ?? 'no display name'})
                  {o.account.quality ? ` · quality ${o.account.quality.toLowerCase()}` : ''}
                </span>
              ) : (
                <div role="alert" className="ab-banner ab-banner--error">
                  <AlertIcon />
                  <span>
                    <b>WhatsApp is not working.</b> {o.account?.ok === false ? o.account.error : 'Unknown problem'}
                  </span>
                </div>
              )}
              <TestWhatsApp realWhatsApp={o.mode === 'meta'} />
            </div>
          </section>

          <DeliveryPanel policy={o.policy} realWhatsApp={o.mode === 'meta'} />

          {o.templates && (
            <section className="ad-card" aria-labelledby="wa-tpl">
              <div className="ad-card__head">
                <h3 id="wa-tpl" className="ad-card__title">
                  Message templates
                </h3>
              </div>
              <div className="ad-card__body" style={{ paddingTop: 0 }}>
                <span className="ad-muted">Needed for walk-ins and for messages sent more than 24 hours after the customer last wrote. Meta must approve each one.</span>
                {o.templates.ok ? (
                  <Table>
                    <Table.Tbody>
                      {o.templates.list.map((t) => (
                        <Table.Tr key={`${t.name}-${t.language}`}>
                          <Table.Td style={{ fontFamily: 'ui-monospace, monospace', fontSize: 13 }}>{t.name}</Table.Td>
                          <Table.Td>{LANGUAGE[t.language] ?? t.language}</Table.Td>
                          <Table.Td>
                            <Badge variant="light" color={TEMPLATE_COLOR[t.status] ?? 'gray'}>
                              {t.status === 'NOT_CREATED' ? 'not created yet' : t.status.toLowerCase()}
                            </Badge>
                            {t.rejectedReason && t.rejectedReason !== 'NONE' && <div className="ad-error">{t.rejectedReason}</div>}
                          </Table.Td>
                        </Table.Tr>
                      ))}
                    </Table.Tbody>
                  </Table>
                ) : (
                  <span className="ad-muted">{o.templates.error}</span>
                )}
              </div>
            </section>
          )}
          <MessageLog />
        </>
      )}
    </>
  );
}
