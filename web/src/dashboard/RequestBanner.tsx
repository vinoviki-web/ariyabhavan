import { api, type ChangeRequest } from '../api';
import { askReason, useRun } from '../floor/actions';
import { people } from '../floor/format';
import { ChatIcon } from '../ui/icons';

export const DECLINE_REASONS = ['No table for the new size soon', 'Kitchen closing soon', 'Please speak to staff'];
/** What the customer is told (server/src/whatsapp/texts.ts); shown so staff know before declining. */
export const DECLINE_NOTE = 'On WhatsApp they are told: “Staff could not make that change. Please speak to staff at the entrance.” Their token stays as it is.';

const sizeText = (partySize: number, sharing: boolean) => `${people(partySize)}${partySize <= 3 ? (sharing ? ', sharing' : ', own table') : ''}`;

/** Customers' WhatsApp requests to change party size or sharing, waiting for staff (Q20, Q21). Same actions as before. */
export function RequestBanners({ requests, compact = false }: { requests: ChangeRequest[]; compact?: boolean }) {
  const run = useRun();
  return (
    <>
      {requests.map((r) => (
        <section key={r.id} className={`db-request${compact ? ' db-request--compact' : ''}`} aria-label="WhatsApp request waiting for a reply">
          <span className="db-request__icon" aria-hidden="true">
            <ChatIcon />
          </span>
          {compact ? (
            <span className="db-request__what">
              <b>Token {r.token.number}</b> asks on WhatsApp to change to <b>{sizeText(r.partySize, r.sharing)}</b>{' '}
              <span className="db-request__now">(now {r.token.partySize})</span>
            </span>
          ) : (
          <span className="db-request__text">
            <span className="db-request__eyebrow">WhatsApp request{r.minutesAgo !== null ? ` · ${r.minutesAgo} min ago` : ''}</span>
            <span className="db-request__what">
              <b>
                Token {r.token.number}
                {r.token.name ? ` · ${r.token.name}` : ''}
              </b>{' '}
              wants <b>{sizeText(r.partySize, r.sharing)}</b>{' '}
              <span className="db-request__now">(now {sizeText(r.token.partySize, r.token.sharing)})</span>
            </span>
          </span>
          )}
          <div className="db-request__actions">
            <button type="button" className="ab-btn ab-btn--primary" onClick={() => run(() => api.approveRequest(r.id), `Token ${r.token.number} updated to ${people(r.partySize)}.`)}>
              Approve
            </button>
            <button
              type="button"
              className="ab-btn db-request__decline"
              onClick={async () => {
                const reason = await askReason(`Decline token ${r.token.number}'s request?`, DECLINE_REASONS, {
                  context: `${r.token.name || 'No name'} wants ${sizeText(r.partySize, r.sharing)} (now ${sizeText(r.token.partySize, r.token.sharing)})`,
                  note: DECLINE_NOTE,
                  go: 'Decline request',
                });
                if (reason) await run(() => api.declineRequest(r.id, reason), 'Request declined. The customer is told on WhatsApp.');
              }}
            >
              Decline…
            </button>
          </div>
        </section>
      ))}
    </>
  );
}
