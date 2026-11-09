import { describe, expect, it } from 'vitest';
import { T } from '../../src/whatsapp/texts.js';
import { LIMITS, type Lang, type OutboundMessage } from '../../src/whatsapp/types.js';

/** Every message the bot can send, in one language, with sample values. */
function allMessages(lang: Lang): [string, OutboundMessage][] {
  return [
    ['chooseLanguage', T.chooseLanguage()],
    ['menu', T.menu(lang)],
    ['help', T.help(lang)],
    ['notUnderstood', T.notUnderstood(lang)],
    ['askSize', T.askSize(lang)],
    ['askBigSize', T.askBigSize(lang)],
    ['askSharing', T.askSharing(lang)],
    ['summary', T.summary(lang, 3, true)],
    ['tokenIssued', T.tokenIssued(lang, { number: 147, partySize: 3, sharing: true, position: 12 })],
    ['tokenIssued 7+', T.tokenIssued(lang, { number: 147, partySize: 12, sharing: false, position: 12 })],
    ['alreadyHasToken', T.alreadyHasToken(lang, 147, 'WAITING')],
    ['closed', T.closed(lang, { open: '06:00', close: '22:30' })],
    ['status', T.status(lang, { number: 147, partySize: 3, sharing: true, status: 'WAITING', position: 4, seats: null })],
    ['noToken', T.noToken(lang)],
    ['cancelledEarlier', T.cancelledEarlier(lang, 147)],
    ['confirmCancel', T.confirmCancel(lang, 147)],
    ['cancelled', T.cancelled(lang, 147)],
    ['position', T.position(lang, 147, 3)],
    ['tableReady', T.tableReady(lang, 147, 'Table 14, side B')],
    ['changeApproved', T.changeApproved(lang, 3, true)],
    ['languageSet', T.languageSet(lang)],
  ];
}

describe('WhatsApp message limits', () => {
  for (const lang of ['en', 'ta'] as const) {
    describe(lang === 'ta' ? 'Tamil' : 'English', () => {
      for (const [name, m] of allMessages(lang)) {
        it(`${name} fits WhatsApp's limits`, () => {
          expect(m.text.length).toBeLessThanOrEqual(LIMITS.body);
          expect(m.buttons && m.list).toBeFalsy(); // one kind of interactive element per message
          if (m.buttons) {
            expect(m.buttons.length).toBeLessThanOrEqual(LIMITS.buttons);
            for (const b of m.buttons) expect(b.title.length, b.title).toBeLessThanOrEqual(LIMITS.buttonTitle);
            expect(new Set(m.buttons.map((b) => b.id)).size).toBe(m.buttons.length);
          }
          if (m.list) {
            expect(m.list.button.length).toBeLessThanOrEqual(LIMITS.listButton);
            expect(m.list.rows.length).toBeLessThanOrEqual(LIMITS.listRows);
            for (const r of m.list.rows) {
              expect(r.title.length, r.title).toBeLessThanOrEqual(LIMITS.rowTitle);
              expect((r.description ?? '').length).toBeLessThanOrEqual(LIMITS.rowDescription);
            }
          }
        });
      }
    });
  }

  it('Tamil messages are actually in Tamil', () => {
    for (const [name, m] of allMessages('ta')) {
      expect(m.text, name).toMatch(/[஀-௿]/);
    }
  });
});
