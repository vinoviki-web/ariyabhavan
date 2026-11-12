import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { changeRequests, customers, tokens, waSessions } from '../db/schema.js';
import { AppError } from '../errors.js';
import { queuePositions } from '../engine/queue.js';
import { normalizeIndianMobile } from '../floor/phone.js';
import { sharingEnabled, type FloorService } from '../floor/service.js';
import { loadFloor } from '../floor/store.js';
import { refusalReason, registrationState, type RefusalReason } from './hours.js';
import { enqueue, recordInbound } from './outbox.js';
import { ID, seatText, T, type StatusKind } from './texts.js';
import type { InboundMessage, Lang, OutboundMessage } from './types.js';

type Intent = 'REGISTER' | 'STATUS' | 'CANCEL' | 'HELP' | 'CHANGE' | 'LANGUAGE' | 'GREET';
type Session = { flow: 'REGISTER' | 'CANCEL' | 'CHANGE'; step: string; data: Record<string, unknown> };
const ACTIVE: StatusKind[] = ['WAITING', 'HELD', 'ARRIVED', 'SEATED'];

// Typed words, in English, Tamil and common transliterations.
const WORDS: [Intent, string[]][] = [
  ['REGISTER', ['register', 'reg', 'join', 'token', 'பதிவு', 'சேர', 'வரிசையில் சேர']],
  ['STATUS', ['status', 'nilai', 'நிலை', 'என் நிலை']],
  ['CANCEL', ['cancel', 'raththu', 'ரத்து']],
  ['HELP', ['help', 'udhavi', 'உதவி', '?']],
  ['LANGUAGE', ['language', 'lang', 'மொழி', 'tamil', 'english', 'தமிழ்']],
  ['GREET', ['hi', 'hii', 'hello', 'hai', 'hey', 'vanakkam', 'வணக்கம்', 'menu', 'மெனு', 'start']],
];
const REPLY_INTENTS: Record<string, Intent> = {
  [ID.REGISTER]: 'REGISTER',
  [ID.STATUS]: 'STATUS',
  [ID.CANCEL]: 'CANCEL',
  [ID.HELP]: 'HELP',
  [ID.CHANGE]: 'CHANGE',
};

function intentOf(msg: InboundMessage): Intent | null {
  if (msg.replyId && REPLY_INTENTS[msg.replyId]) return REPLY_INTENTS[msg.replyId]!;
  const text = msg.text?.trim().toLowerCase().replace(/[.!]+$/, '');
  if (!text) return null;
  for (const [intent, words] of WORDS) if (words.includes(text)) return intent;
  return null;
}

const yesWords = ['yes', 'y', 'ok', 'ஆம்', 'சரி', 'aam', 'sari'];
const noWords = ['no', 'n', 'இல்லை', 'illai'];

/**
 * The WhatsApp conversation (Q42–Q55). Each message is handled on its own:
 * the step a customer is on is kept in wa_sessions with no timeout, so they can
 * come back later and carry on (Q51, Q52).
 */
export class WhatsAppBot {
  constructor(
    private readonly db: Db,
    private readonly floor: FloorService,
    private readonly clock: () => Date = () => new Date(),
    private readonly staffAvailable: () => boolean = () => true,
  ) {}

  async handle(raw: InboundMessage) {
    const now = this.clock();
    const phone = normalizeIndianMobile(raw.phone) ?? `+${raw.phone.replace(/\D/g, '')}`;
    const msg = { ...raw, phone };
    const fresh = await recordInbound(
      this.db,
      phone,
      { text: msg.text ?? null, replyId: msg.replyId ?? null, replyLabel: msg.replyLabel ?? null },
      msg.providerMessageId,
    );
    if (!fresh) return; // WhatsApp sent the same message again (webhook retry)

    const [customer] = await this.db
      .insert(customers)
      .values({ phone, profileName: msg.profileName ?? null, lastInboundAt: now })
      .onConflictDoUpdate({
        target: customers.phone,
        set: { lastInboundAt: now, ...(msg.profileName ? { profileName: msg.profileName } : {}) },
      })
      .returning();

    const reply = (body: OutboundMessage, kind = 'REPLY', tokenId?: string) => enqueue(this.db, { phone, body, kind, tokenId });

    // Language first: chosen once, remembered.
    if (msg.replyId === ID.LANG_TA || msg.replyId === ID.LANG_EN) {
      const lang: Lang = msg.replyId === ID.LANG_TA ? 'ta' : 'en';
      await this.db.update(customers).set({ language: lang }).where(eq(customers.phone, phone));
      return reply(T.languageSet(lang));
    }
    const lang = customer!.language as Lang | null;
    if (!lang) return reply(T.chooseLanguage());

    const session = await this.session(phone);
    const intent = intentOf(msg);

    // An answer to the step they are on takes priority over menu words.
    if (session && !intent) {
      const handled = await this.continueSession(phone, lang, session, msg, customer!.profileName);
      if (handled) return;
    }

    switch (intent) {
      case 'REGISTER':
        return this.register(phone, lang, session);
      case 'STATUS':
        return this.status(phone, lang);
      case 'CANCEL':
        return this.cancel(phone, lang);
      case 'CHANGE':
        return this.change(phone, lang);
      case 'HELP':
        return reply(T.help(lang));
      case 'LANGUAGE':
        return reply(T.chooseLanguage());
      case 'GREET':
        return reply(T.menu(lang));
      default:
        // A tap on an old button from a finished step, or something we don't understand.
        return reply(T.notUnderstood(lang));
    }
  }

  // ── Registration (Q43, Q50–Q55) ──────────────────────────────────────────

  private async register(phone: string, lang: Lang, session: Session | null) {
    const active = await this.activeToken(phone);
    if (active) {
      if (session?.flow === 'REGISTER') await this.endSession(phone);
      return this.say(phone, T.alreadyHasToken(lang, active.number, active.status));
    }
    const reg = await registrationState(this.db, this.clock(), this.staffAvailable());
    if (!reg.open) return this.refuse(phone, lang, reg);

    if (session?.flow === 'REGISTER') return this.prompt(phone, lang, session); // resume where they stopped
    const fresh: Session = { flow: 'REGISTER', step: 'SIZE', data: {} };
    await this.saveSession(phone, fresh);
    return this.prompt(phone, lang, fresh);
  }

  /** Re-asks the question for the step the customer is on. */
  private async prompt(phone: string, lang: Lang, s: Session) {
    const { partySize, sharing } = s.data as { partySize?: number; sharing?: boolean };
    switch (s.step) {
      case 'SIZE':
        return this.say(phone, T.askSize(lang));
      case 'BIG_SIZE':
        return this.say(phone, T.askBigSize(lang));
      case 'SHARING':
        return this.say(phone, T.askSharing(lang));
      case 'CONFIRM':
        return this.say(phone, T.summary(lang, partySize!, partySize! <= 3 ? (sharing ?? false) : null));
      default:
        return this.say(phone, T.menu(lang));
    }
  }

  private async continueSession(phone: string, lang: Lang, s: Session, msg: InboundMessage, profileName: string | null) {
    const text = msg.text?.trim().toLowerCase() ?? '';
    const id = msg.replyId ?? '';
    const number = /^\d{1,2}$/.test(text) ? Number(text) : null;
    const share = sharingEnabled(this.db);

    if (s.flow === 'CANCEL') {
      if (id === ID.CANCEL_YES || yesWords.includes(text)) { await this.doCancel(phone, lang, s.data.tokenId as string); return true; }
      if (id === ID.CANCEL_NO || noWords.includes(text)) {
        await this.endSession(phone);
        await this.say(phone, T.keptToken(lang, s.data.number as number));
        return true;
      }
      return false;
    }

    // Registration and change requests share the size / sharing questions.
    const afterSize = async (size: number) => {
      const next: Session = { ...s, data: { ...s.data, partySize: size } };
      if (size <= 3 && (await share)) next.step = 'SHARING';
      else {
        next.data.sharing = false;
        next.step = s.flow === 'CHANGE' ? 'DONE' : 'CONFIRM';
      }
      return this.advance(phone, lang, next, profileName);
    };

    switch (s.step) {
      case 'SIZE': {
        if (id === ID.SIZE('7+')) { await this.advance(phone, lang, { ...s, step: 'BIG_SIZE' }, profileName); return true; }
        const size = id.startsWith('size:') ? Number(id.slice(5)) : number;
        if (size && size >= 1 && size <= 30) { await afterSize(size); return true; }
        return false;
      }
      case 'BIG_SIZE': {
        if (number && number >= 7 && number <= 30) { await afterSize(number); return true; }
        if (number !== null) { await this.say(phone, T.badBigSize(lang)); return true; }
        return false;
      }
      case 'SHARING': {
        const yes = id === ID.SHARE_YES || yesWords.includes(text);
        const no = id === ID.SHARE_NO || noWords.includes(text);
        if (!yes && !no) return false;
        const data = { ...s.data, sharing: yes };
        { await this.advance(phone, lang, { ...s, data, step: s.flow === 'CHANGE' ? 'DONE' : 'CONFIRM' }, profileName); return true; }
      }
      case 'CONFIRM': {
        if (id === ID.EDIT_SIZE) { await this.advance(phone, lang, { ...s, step: 'SIZE' }, profileName); return true; }
        if (id === ID.EDIT_SHARING) { await this.advance(phone, lang, { ...s, step: 'SHARING' }, profileName); return true; }
        if (id === ID.CONFIRM || yesWords.includes(text)) { await this.confirm(phone, lang, s, profileName); return true; }
        return false;
      }
    }
    return false;
  }

  private async advance(phone: string, lang: Lang, s: Session, profileName: string | null) {
    if (s.flow === 'CHANGE' && s.step === 'DONE') return this.submitChange(phone, lang, s);
    await this.saveSession(phone, s);
    return this.prompt(phone, lang, s);
  }

  private async confirm(phone: string, lang: Lang, s: Session, profileName: string | null) {
    const reg = await registrationState(this.db, this.clock(), this.staffAvailable());
    if (!reg.open) return this.refuse(phone, lang, reg);
    const partySize = s.data.partySize as number;
    const sharing = Boolean(s.data.sharing);
    try {
      const token = await this.floor.register(null, { phone, partySize, sharing, name: profileName, source: 'WHATSAPP' });
      await this.endSession(phone);
      await enqueue(this.db, {
        phone,
        tokenId: token.id,
        kind: 'TOKEN_ISSUED',
        dedupeKey: `issued:${token.id}`,
        body: T.tokenIssued(lang, { number: token.number, partySize: token.partySize, sharing: token.sharing, position: token.position }),
      });
    } catch (err) {
      if (err instanceof AppError && err.code === 'DUPLICATE_ACTIVE_TOKEN') {
        await this.endSession(phone);
        const active = await this.activeToken(phone);
        if (active) return this.say(phone, T.alreadyHasToken(lang, active.number, active.status));
      }
      throw err;
    }
  }

  // ── Status (Q40, Q41) ─────────────────────────────────────────────────────

  private async status(phone: string, lang: Lang) {
    const active = await this.activeToken(phone);
    if (!active) {
      const [latest] = await this.db.select().from(tokens).where(eq(tokens.phone, phone)).orderBy(desc(tokens.createdAt)).limit(1);
      if (latest?.status === 'CANCELLED') return this.say(phone, T.cancelledEarlier(lang, latest.number));
      return this.say(phone, T.noToken(lang));
    }
    const { state, allocRows, tableRows } = await loadFloor(this.db);
    const position = active.status === 'WAITING' ? (queuePositions(state.tokens).get(active.id) ?? null) : null;
    const mine = allocRows.filter((a) => a.tokenId === active.id);
    const seats = mine.length
      ? seatText(lang, mine.map((a) => ({ tableNumber: tableRows.find((t) => t.id === a.tableId)!.number, placement: a.placement })))
      : null;
    return this.say(
      phone,
      T.status(lang, { number: active.number, partySize: active.partySize, sharing: active.sharing, status: active.status, position, seats }),
    );
  }

  // ── Cancel (Q17, Q18) ─────────────────────────────────────────────────────

  private async cancel(phone: string, lang: Lang) {
    const active = await this.activeToken(phone);
    if (!active) return this.say(phone, T.noToken(lang));
    if (active.status === 'SEATED') return this.say(phone, T.alreadySeated(lang));
    await this.saveSession(phone, { flow: 'CANCEL', step: 'CONFIRM', data: { tokenId: active.id, number: active.number } });
    return this.say(phone, T.confirmCancel(lang, active.number));
  }

  private async doCancel(phone: string, lang: Lang, tokenId: string) {
    await this.endSession(phone);
    const active = await this.activeToken(phone);
    if (!active || active.id !== tokenId) return this.say(phone, T.noToken(lang));
    if (active.status === 'SEATED') return this.say(phone, T.alreadySeated(lang));
    await this.floor.cancelByCustomer(tokenId);
    // Same dedupe key as the notifier, so the customer gets one confirmation.
    await enqueue(this.db, { phone, tokenId, kind: 'CANCELLED', body: T.cancelled(lang, active.number), dedupeKey: `cancelled:${tokenId}` });
  }

  // ── Change requests (Q20, Q21) ────────────────────────────────────────────

  private async change(phone: string, lang: Lang) {
    const active = await this.activeToken(phone);
    if (!active) return this.say(phone, T.noToken(lang));
    if (active.status !== 'WAITING') return this.say(phone, T.cannotChangeNow(lang));
    const [pending] = await this.db
      .select({ id: changeRequests.id })
      .from(changeRequests)
      .where(and(eq(changeRequests.tokenId, active.id), eq(changeRequests.status, 'PENDING')));
    if (pending) return this.say(phone, T.changePending(lang));
    const s: Session = { flow: 'CHANGE', step: 'SIZE', data: { tokenId: active.id } };
    await this.saveSession(phone, s);
    return this.prompt(phone, lang, s);
  }

  private async submitChange(phone: string, lang: Lang, s: Session) {
    await this.endSession(phone);
    const active = await this.activeToken(phone);
    if (!active || active.id !== s.data.tokenId || active.status !== 'WAITING') return this.say(phone, T.cannotChangeNow(lang));
    await this.db.insert(changeRequests).values({
      tokenId: active.id,
      partySize: s.data.partySize as number,
      sharing: Boolean(s.data.sharing),
    });
    await this.say(phone, T.changeRequested(lang));
    this.onRequest();
  }

  /** Set by the WhatsApp service so dashboards refresh when a change request arrives. */
  onRequest: () => void = () => {};

  /** Set by the app to log why a WhatsApp registration was refused. Only the reason is passed, never customer details. */
  onRegistrationRefused: (reason: RefusalReason) => void = () => {};

  /** The customer is told why no token can be given now; the reason is reported for the log. */
  private refuse(phone: string, lang: Lang, reg: Awaited<ReturnType<typeof registrationState>>) {
    const reason = refusalReason(reg);
    if (reason) this.onRegistrationRefused(reason);
    return this.say(phone, reg.noStaff ? T.registerAtEntrance(lang) : T.closed(lang, reg.hours, reg.mode === 'EMERGENCY'));
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  private say(phone: string, body: OutboundMessage) {
    return enqueue(this.db, { phone, body, kind: 'REPLY' });
  }

  private async activeToken(phone: string) {
    const [row] = await this.db
      .select()
      .from(tokens)
      .where(and(eq(tokens.phone, phone), inArray(tokens.status, ACTIVE)))
      .limit(1);
    return row ?? null;
  }

  private async session(phone: string): Promise<Session | null> {
    const [row] = await this.db.select().from(waSessions).where(eq(waSessions.phone, phone));
    return row ? { flow: row.flow as Session['flow'], step: row.step, data: row.data as Record<string, unknown> } : null;
  }

  private async saveSession(phone: string, s: Session) {
    const now = this.clock();
    await this.db
      .insert(waSessions)
      .values({ phone, flow: s.flow, step: s.step, data: s.data, updatedAt: now })
      .onConflictDoUpdate({ target: waSessions.phone, set: { flow: s.flow, step: s.step, data: s.data, updatedAt: now } });
  }

  private async endSession(phone: string) {
    await this.db.delete(waSessions).where(eq(waSessions.phone, phone));
  }
}
