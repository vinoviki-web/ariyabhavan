import { useMediaQuery } from '@mantine/hooks';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { io } from 'socket.io-client';
import { api, type WaMessage } from '../api';
import { showError } from '../floor/actions';
import { timeOf } from '../floor/format';
import { BrandIcon } from '../ui/icons';
import { PageHeader, Pill } from '../ui/PageHeader';
import './simulator.css';

type Chat = { phone: string; name: string };
type ListMsg = NonNullable<WaMessage['body']['list']>;

/** 10 digits typed with or without +91 / spaces. Any 10 digits work in the simulator, as before. */
const digitsOf = (input: string) => {
  const d = input.replace(/\D/g, '');
  return d.length === 12 && d.startsWith('91') ? d.slice(2) : d;
};
const pretty = (tenDigits: string) => `${tenDigits.slice(0, 5)} ${tenDigits.slice(5)}`;

const Close = () => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);

/** One message. The customer's own are on the right; the bot's buttons and list can be tapped, as on a phone. */
function Bubble({ m, onTap, onList }: { m: WaMessage; onTap: (replyId: string, label: string) => void; onList: (list: ListMsg) => void }) {
  if (m.direction === 'IN') {
    return (
      <li className="sim-msg sim-msg--mine">
        <span className="sim-bubble sim-bubble--mine">
          {m.body.replyLabel ?? m.body.text ?? ''}
          <span className="sim-time">{timeOf(m.at)}</span>
        </span>
      </li>
    );
  }
  return (
    <li className="sim-msg sim-msg--bot">
      <span className="sim-bubble">
        {m.body.text}
        <span className="sim-meta">
          {m.templateName && (
            <span className="sim-tag sim-tag--tpl" title={m.templateName}>
              Template
            </span>
          )}
          {m.status === 'SKIPPED' && <span className="sim-tag sim-tag--skip">Not sent: outside 24 h</span>}
          {m.status === 'FAILED' && <span className="sim-tag sim-tag--fail">Failed</span>}
          <span className="sim-time sim-time--bot">{timeOf(m.at)}</span>
        </span>
      </span>
      {m.body.buttons?.map((b) => (
        <button key={b.id} type="button" className="sim-reply" onClick={() => onTap(b.id, b.title)}>
          {b.title}
        </button>
      ))}
      {m.body.list && (
        <button type="button" className="sim-reply" onClick={() => onList(m.body.list!)}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <path d="M5 7h14M5 12h14M5 17h14" />
          </svg>
          {m.body.list.button}
        </button>
      )}
    </li>
  );
}

function ChatPanel({ chat, compact, onBack }: { chat: Chat; compact: boolean; onBack: () => void }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState('');
  const [list, setList] = useState<ListMsg | null>(null);
  const messages = useQuery({ queryKey: ['wa', 'messages', chat.phone], queryFn: () => api.simMessages(chat.phone) });

  const send = async (input: { text?: string; replyId?: string; replyLabel?: string }) => {
    try {
      await api.simSend({ phone: chat.phone, profileName: chat.name, ...input });
      await queryClient.invalidateQueries({ queryKey: ['wa'] });
    } catch (err) {
      showError(err);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    void send({ text });
  };
  const tap = (replyId: string, label: string) => {
    setList(null);
    void send({ replyId, replyLabel: label });
  };
  const items = messages.data?.messages ?? [];

  return (
    <section className={`sim-chat${compact ? ' sim-chat--compact' : ''}`} aria-label="Chat as a customer">
      <header className="sim-chat__head">
        {compact && (
          <button type="button" className="sim-icon-btn" aria-label="Back to conversations" onClick={onBack}>
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M15 5l-7 7 7 7" />
            </svg>
          </button>
        )}
        <span className="sim-chat__avatar" aria-hidden="true">
          <BrandIcon size={20} />
        </span>
        <span className="sim-chat__who">
          <span className="sim-chat__bot">Arya Bhavan bot</span>
          <span className="sim-chat__as">
            Chatting as <b>{chat.name || 'customer'}</b> · +91 {pretty(chat.phone)}
          </span>
        </span>
        <span className="sim-chat__pill" title="Nothing is sent to real WhatsApp">
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z" />
            <path d="M5.5 18.5l13-13" />
          </svg>
          {compact ? 'Test' : 'Simulator · not sent'}
        </span>
      </header>

      {/* column-reverse keeps the newest message in view */}
      <div className="sim-chat__scroll">
        <ol className="sim-chat__list" aria-label="Messages" aria-live="polite">
          <li className="sim-day">Today</li>
          {messages.isSuccess && items.length === 0 && (
            <li className="sim-start">
              <span className="sim-start__icon" aria-hidden="true">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20.5 12a8.5 8.5 0 0 1-12.3 7.6L3.5 21l1.4-4.6A8.5 8.5 0 1 1 20.5 12z" />
                </svg>
              </span>
              <span className="sim-start__title">Say “Hi” to start</span>
              <span className="sim-start__text">Type as the customer would. The bot answers exactly as it does on WhatsApp.</span>
              <button type="button" className="ab-btn ab-btn--primary" onClick={() => void send({ text: 'Hi' })}>
                Send “Hi”
              </button>
            </li>
          )}
          {items.map((m) => (
            <Bubble key={m.id} m={m} onTap={tap} onList={setList} />
          ))}
        </ol>
      </div>

      <form className="sim-composer" aria-label="Send a message" onSubmit={submit}>
        <label className="sim-composer__field">
          <span className="sr-only">Message as the customer</span>
          <input
            type="text"
            value={draft}
            placeholder={compact ? 'Message (Hi, STATUS…)' : 'Type a message (e.g. Hi, REGISTER, STATUS)'}
            onChange={(e) => setDraft(e.currentTarget.value)}
          />
        </label>
        <button type="submit" className="sim-send" aria-label="Send">
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12h13M13 6l6 6-6 6" />
          </svg>
        </button>
      </form>

      {list && (
        <>
          <div className="sim-sheet__scrim" aria-hidden="true" onClick={() => setList(null)} />
          <div className="sim-sheet" role="dialog" aria-label={list.button} onKeyDown={(e) => e.key === 'Escape' && setList(null)}>
            <span className="sim-sheet__grab" aria-hidden="true" />
            <div className="sim-sheet__head">
              <span>{list.button}</span>
              <button type="button" className="sim-icon-btn" aria-label="Close" onClick={() => setList(null)} autoFocus>
                <Close />
              </button>
            </div>
            {list.rows.map((r) => (
              <button key={r.id} type="button" className="sim-sheet__row" onClick={() => tap(r.id, r.title)}>
                <span className="sim-sheet__text">
                  <span className="sim-sheet__title">{r.title}</span>
                  {r.description && <span className="sim-sheet__desc">{r.description}</span>}
                </span>
                <span className="sim-sheet__ring" aria-hidden="true" />
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

/**
 * WhatsApp simulator (approved Sim boards). Same API and live updates as before; its socket
 * also counts as a staff screen for the WhatsApp pause rule (Q66), as before.
 */
export function SimulatorScreen() {
  const queryClient = useQueryClient();
  const phoneLayout = useMediaQuery('(max-width: 767px)') ?? false;
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [active, setActive] = useState<Chat | null>(null);
  const [live, setLive] = useState(false);
  const conversations = useQuery({ queryKey: ['wa', 'list'], queryFn: api.simConversations });

  useEffect(() => {
    const socket = io({ path: '/socket.io', transports: ['websocket'] });
    socket.on('connect', () => setLive(true));
    socket.on('disconnect', () => setLive(false));
    socket.on('wa:message', () => queryClient.invalidateQueries({ queryKey: ['wa'] }));
    return () => {
      socket.close();
    };
  }, [queryClient]);

  const digits = digitsOf(phone);
  const phoneBad = digits.length > 0 && digits.length !== 10;
  const open = (e: FormEvent) => {
    e.preventDefault();
    if (digits.length !== 10) return;
    setActive({ phone: digits, name: name.trim() });
  };
  const convs = (conversations.data?.conversations ?? []).map((c) => ({ ...c, digits: c.phone.replace(/\D/g, '').slice(-10) }));
  const showChat = !!active && phoneLayout;

  const header = (
    <PageHeader
      title="WhatsApp simulator"
      actions={live ? <Pill tone="live">Live · updates as the bot replies</Pill> : <Pill tone="warn">Reconnecting…</Pill>}
    />
  );

  if (showChat) return <ChatPanel key={active.phone} chat={active} compact onBack={() => setActive(null)} />;

  return (
    <>
      {header}
      <p className="sim-desc">
        Chat as a customer to test the bot. Nothing is sent to real WhatsApp. Messages appear here exactly as customers will see them.
      </p>
      <div className="sim-layout">
        <div className="sim-side">
          <form className="sim-card sim-start-form" aria-label="Chat as a customer" onSubmit={open} noValidate>
            <h2 className="sim-card__title">Chat as a customer</h2>
            <label className="sim-field">
              <span className="sim-field__label">Mobile</span>
              <span className={`sim-input sim-input--phone${phoneBad ? ' is-bad' : ''}`}>
                <span className="sim-input__prefix">+91</span>
                <input type="tel" inputMode="numeric" placeholder="10-digit mobile" value={phone} aria-invalid={phoneBad} onChange={(e) => setPhone(e.currentTarget.value)} />
              </span>
              {phoneBad && <span className="sim-field__error">Enter a 10-digit Indian mobile number</span>}
            </label>
            <label className="sim-field">
              <span className="sim-field__label">WhatsApp name</span>
              <span className="sim-input">
                <input type="text" placeholder="e.g. Priya" value={name} onChange={(e) => setName(e.currentTarget.value)} />
              </span>
            </label>
            <button type="submit" className="ab-btn ab-btn--primary sim-open" disabled={digits.length !== 10}>
              Open chat
            </button>
          </form>

          <section className="sim-card sim-convs" aria-labelledby="sim-conv">
            <h2 id="sim-conv" className="sim-convs__title">
              Conversations <span>· {convs.length}</span>
            </h2>
            <ul>
              {convs.length === 0 && <li className="sim-convs__empty">No chats yet. Open one above.</li>}
              {convs.map((c) => {
                const on = active?.phone === c.digits;
                const label = c.name ?? 'Unknown';
                return (
                  <li key={c.phone}>
                    <button
                      type="button"
                      className={`sim-conv${on ? ' is-on' : ''}`}
                      aria-current={on ? 'true' : undefined}
                      onClick={() => setActive({ phone: c.digits, name: c.name ?? '' })}
                    >
                      <span className="sim-conv__avatar" aria-hidden="true">
                        {label.charAt(0).toUpperCase()}
                      </span>
                      <span className="sim-conv__text">
                        <span className="sim-conv__name">{label}</span>
                        <span className="sim-conv__phone">+91 {pretty(c.digits)}</span>
                      </span>
                      <span className="sim-conv__time">{timeOf(c.lastAt)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        <div className="sim-main">
          {active ? (
            <ChatPanel key={active.phone} chat={active} compact={false} onBack={() => setActive(null)} />
          ) : (
            <div className="sim-none">
              <span className="sim-none__title">Open a chat to start</span>
              <span className="sim-none__text">Enter a mobile number on the left, or pick a conversation.</span>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
