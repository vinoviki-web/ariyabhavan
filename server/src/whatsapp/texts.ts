/**
 * Every customer-facing WhatsApp message, in Tamil and English.
 *
 * The Tamil is a first draft: have it reviewed by a native speaker before going
 * live. Button titles must stay within 20 characters and list rows within 24
 * (checked by test/whatsapp/texts.test.ts).
 */
import type { Lang, OutboundMessage } from './types.js';

type Placement = 'WHOLE' | 'A' | 'B';

export const RESTAURANT_NAME: Record<Lang, string> = {
  en: 'Nagerkovil Arya Bhavan',
  ta: 'நாகர்கோவில் ஆர்யா பவன்',
};

/** Reply ids used by buttons and list rows. */
export const ID = {
  LANG_TA: 'lang:ta',
  LANG_EN: 'lang:en',
  REGISTER: 'menu:register',
  STATUS: 'menu:status',
  CANCEL: 'menu:cancel',
  HELP: 'menu:help',
  CHANGE: 'menu:change',
  SIZE: (n: number | '7+') => `size:${n}`,
  SHARE_YES: 'share:yes',
  SHARE_NO: 'share:no',
  CONFIRM: 'reg:confirm',
  EDIT_SIZE: 'reg:edit-size',
  EDIT_SHARING: 'reg:edit-sharing',
  CANCEL_YES: 'cancel:yes',
  CANCEL_NO: 'cancel:no',
} as const;

const yesNo = (lang: Lang, v: boolean) => (lang === 'ta' ? (v ? 'ஆம்' : 'இல்லை') : v ? 'Yes' : 'No');
const peopleText = (lang: Lang, n: number) => (lang === 'ta' ? `${n} ${n === 1 ? 'நபர்' : 'பேர்'}` : `${n} ${n === 1 ? 'person' : 'people'}`);

export function seatText(lang: Lang, seats: { tableNumber: number; placement: Placement }[]) {
  return seats
    .map((s) =>
      lang === 'ta'
        ? `மேஜை ${s.tableNumber}${s.placement === 'WHOLE' ? '' : `, பக்கம் ${s.placement}`}`
        : `Table ${s.tableNumber}${s.placement === 'WHOLE' ? '' : `, side ${s.placement}`}`,
    )
    .join(' + ');
}

export type StatusKind = 'WAITING' | 'HELD' | 'ARRIVED' | 'SEATED' | 'COMPLETED' | 'CANCELLED';
export const STATUS: Record<Lang, Record<StatusKind, string>> = {
  en: { WAITING: 'Waiting', HELD: 'Table ready', ARRIVED: 'At the entrance', SEATED: 'Seated', COMPLETED: 'Completed', CANCELLED: 'Cancelled' },
  ta: { WAITING: 'காத்திருக்கிறது', HELD: 'மேஜை தயார்', ARRIVED: 'நுழைவாயிலில்', SEATED: 'அமர்ந்துள்ளீர்கள்', COMPLETED: 'நிறைவடைந்தது', CANCELLED: 'ரத்து செய்யப்பட்டது' },
};

export const T = {
  /** First contact: shown in both languages because we don't know theirs yet. */
  chooseLanguage: (): OutboundMessage => ({
    text: 'வணக்கம்! Vanakkam! Welcome to Nagerkovil Arya Bhavan.\nஉங்கள் மொழியைத் தேர்ந்தெடுக்கவும் / Please choose your language.',
    buttons: [
      { id: ID.LANG_TA, title: 'தமிழ்' },
      { id: ID.LANG_EN, title: 'English' },
    ],
  }),

  menu: (lang: Lang, intro?: string): OutboundMessage => ({
    text:
      intro ??
      (lang === 'ta'
        ? `${RESTAURANT_NAME.ta}-க்கு வரவேற்கிறோம்! என்ன செய்ய விரும்புகிறீர்கள்?`
        : `Welcome to ${RESTAURANT_NAME.en}! What would you like to do?`),
    list: {
      button: lang === 'ta' ? 'மெனு' : 'Menu',
      rows:
        lang === 'ta'
          ? [
              { id: ID.REGISTER, title: 'வரிசையில் சேர', description: 'டோக்கன் பெறுங்கள்' },
              { id: ID.STATUS, title: 'என் நிலை', description: 'டோக்கன், வரிசையில் இடம்' },
              { id: ID.CANCEL, title: 'டோக்கனை ரத்து செய்', description: 'வரிசையிலிருந்து விலகுங்கள்' },
              { id: ID.HELP, title: 'உதவி' },
            ]
          : [
              { id: ID.REGISTER, title: 'Join the queue', description: 'Get a token' },
              { id: ID.STATUS, title: 'My status', description: 'Your token and place in the queue' },
              { id: ID.CANCEL, title: 'Cancel my token', description: 'Leave the queue' },
              { id: ID.HELP, title: 'Help' },
            ],
    },
  }),

  help: (lang: Lang): OutboundMessage => ({
    text:
      lang === 'ta'
        ? 'இவற்றில் ஒன்றை அனுப்பவும்:\n• REGISTER – வரிசையில் சேர\n• STATUS – உங்கள் டோக்கன், இடம்\n• CANCEL – டோக்கனை ரத்து செய்\n• LANGUAGE – மொழியை மாற்று'
        : 'Send one of these:\n• REGISTER – join the queue\n• STATUS – your token and place\n• CANCEL – cancel your token\n• LANGUAGE – change language',
  }),

  notUnderstood: (lang: Lang): OutboundMessage =>
    T.menu(lang, lang === 'ta' ? 'மன்னிக்கவும், புரியவில்லை. மெனுவிலிருந்து தேர்வு செய்யவும்.' : "Sorry, I didn't understand. Please choose from the menu."),

  askSize: (lang: Lang): OutboundMessage => ({
    text: lang === 'ta' ? 'உங்களையும் சேர்த்து எத்தனை பேர்?' : 'How many people, including you?',
    list: {
      button: lang === 'ta' ? 'தேர்வு செய்க' : 'Choose',
      rows: [
        ...[1, 2, 3, 4, 5, 6].map((n) => ({ id: ID.SIZE(n), title: peopleText(lang, n) })),
        { id: ID.SIZE('7+'), title: lang === 'ta' ? '7 அல்லது அதற்கு மேல்' : '7 or more' },
      ],
    },
  }),

  askBigSize: (lang: Lang): OutboundMessage => ({
    text: lang === 'ta' ? 'எத்தனை பேர் என்று எண்ணாக அனுப்பவும் (7 முதல் 30 வரை).' : 'Please type the number of people (7 to 30).',
  }),

  badBigSize: (lang: Lang): OutboundMessage => ({
    text: lang === 'ta' ? '7 முதல் 30 வரை ஒரு எண்ணை அனுப்பவும்.' : 'Please type a number from 7 to 30.',
  }),

  askSharing: (lang: Lang): OutboundMessage => ({
    text:
      lang === 'ta'
        ? 'மற்றொரு குழுவுடன் மேஜையைப் பகிர்ந்து கொள்ள சம்மதமா? மேஜையின் ஒரு பக்கம் உங்களுக்கு மட்டும். பகிர்வது அனைவருக்கும் விரைவில் இடம் கிடைக்க உதவும்.'
        : 'Are you OK sharing a table with another group? You get your own side of the table. Sharing helps everyone get seated sooner.',
    buttons: [
      { id: ID.SHARE_YES, title: lang === 'ta' ? 'சரி, பகிரலாம்' : 'Yes, can share' },
      { id: ID.SHARE_NO, title: lang === 'ta' ? 'தனி மேஜை' : 'No, own table' },
    ],
  }),

  summary: (lang: Lang, partySize: number, sharing: boolean | null): OutboundMessage => {
    const asksSharing = sharing !== null;
    return {
      text:
        lang === 'ta'
          ? `சரிபார்க்கவும்:\nநபர்கள்: ${partySize}${asksSharing ? `\nபகிர்வு: ${yesNo(lang, sharing)}` : ''}\n\nடோக்கன் பெற உறுதி செய்யவும்.`
          : `Please check:\nPeople: ${partySize}${asksSharing ? `\nSharing: ${yesNo(lang, sharing)}` : ''}\n\nConfirm to get your token.`,
      buttons: [
        { id: ID.CONFIRM, title: lang === 'ta' ? 'உறுதி செய்' : 'Confirm' },
        { id: ID.EDIT_SIZE, title: lang === 'ta' ? 'நபர்களை மாற்று' : 'Change people' },
        ...(asksSharing ? [{ id: ID.EDIT_SHARING, title: lang === 'ta' ? 'பகிர்வை மாற்று' : 'Change sharing' }] : []),
      ],
    };
  },

  tokenIssued: (lang: Lang, t: { number: number; partySize: number; sharing: boolean; position: number }): OutboundMessage => {
    const big = t.partySize > 6;
    const text =
      lang === 'ta'
        ? `உங்கள் டோக்கன் எண்: ${t.number}\nநபர்கள்: ${t.partySize}${t.partySize <= 3 ? `\nபகிர்வு: ${yesNo(lang, t.sharing)}` : ''}\nவரிசையில் உங்கள் இடம்: ${t.position}\n\n${
            big
              ? 'உங்கள் குழுவுக்கு ஊழியர்கள் மேஜைகளை இணைத்துத் தருவார்கள். அழைக்கப்படும்போது நுழைவாயிலில் ஊழியரைச் சந்திக்கவும்.'
              : 'உங்கள் மேஜை தயாரானதும் செய்தி அனுப்புவோம். உணவகத்தின் அருகிலேயே இருக்கவும்.'
          }`
        : `Your token number: ${t.number}\nPeople: ${t.partySize}${t.partySize <= 3 ? `\nSharing: ${yesNo(lang, t.sharing)}` : ''}\nYour place in the queue: ${t.position}\n\n${
            big
              ? 'Staff will join tables for your group. When called, please meet staff at the entrance.'
              : 'We will message you when your table is ready. Please stay near the restaurant.'
          }`;
    return { text };
  },

  alreadyHasToken: (lang: Lang, number: number, status: StatusKind): OutboundMessage => ({
    text:
      lang === 'ta'
        ? `உங்களிடம் ஏற்கனவே டோக்கன் ${number} உள்ளது (${STATUS.ta[status]}). உங்கள் இடத்தைப் பார்க்க STATUS அனுப்பவும்.`
        : `You already have token ${number} (${STATUS.en[status]}). Send STATUS to see your place.`,
  }),

  closed: (lang: Lang, hours: { open: string; close: string }, emergency = false): OutboundMessage => ({
    text: emergency
      ? lang === 'ta'
        ? 'மன்னிக்கவும், உணவகம் தற்காலிகமாக மூடப்பட்டுள்ளது. புதிய டோக்கன்கள் வழங்கப்படவில்லை.'
        : 'Sorry, the restaurant is temporarily closed. We are not taking new tokens.'
      : lang === 'ta'
        ? `மன்னிக்கவும், இப்போது புதிய டோக்கன்கள் வழங்கப்படவில்லை. திறந்திருக்கும் நேரம்: ${hours.open}–${hours.close}. STATUS, CANCEL இன்னும் பயன்படுத்தலாம்.`
        : `Sorry, we are not taking new tokens right now. Opening hours: ${hours.open}–${hours.close}. You can still use STATUS and CANCEL.`,
  }),

  /** Staff screens are offline (internet down at the restaurant): register on paper instead (Q66). */
  registerAtEntrance: (lang: Lang): OutboundMessage => ({
    text:
      lang === 'ta'
        ? 'மன்னிக்கவும், இப்போது WhatsApp மூலம் டோக்கன் வழங்க முடியவில்லை. நுழைவாயிலில் எங்கள் ஊழியரிடம் பதிவு செய்யவும். STATUS, CANCEL இன்னும் பயன்படுத்தலாம்.'
        : 'Sorry, we cannot give tokens on WhatsApp right now. Please register with our staff at the entrance. You can still use STATUS and CANCEL.',
  }),

  status: (
    lang: Lang,
    t: { number: number; partySize: number; sharing: boolean; status: StatusKind; position: number | null; seats: string | null },
  ): OutboundMessage => {
    const lines =
      lang === 'ta'
        ? [`டோக்கன் ${t.number}`, `நபர்கள்: ${t.partySize}`, `பகிர்வு: ${yesNo(lang, t.sharing)}`, `நிலை: ${STATUS.ta[t.status]}${t.seats ? ` – ${t.seats}` : ''}`]
        : [`Token ${t.number}`, `People: ${t.partySize}`, `Sharing: ${yesNo(lang, t.sharing)}`, `Status: ${STATUS.en[t.status]}${t.seats ? ` – ${t.seats}` : ''}`];
    if (t.position !== null) lines.push(lang === 'ta' ? `வரிசையில் இடம்: ${t.position}` : `Place in the queue: ${t.position}`);
    const canChange = t.status === 'WAITING';
    const canCancel = t.status === 'WAITING' || t.status === 'HELD' || t.status === 'ARRIVED';
    const buttons = [
      ...(canChange ? [{ id: ID.CHANGE, title: lang === 'ta' ? 'நபர்களை மாற்று' : 'Change people' }] : []),
      ...(canCancel ? [{ id: ID.CANCEL, title: lang === 'ta' ? 'டோக்கனை ரத்து செய்' : 'Cancel token' }] : []),
    ];
    return { text: lines.join('\n'), ...(buttons.length ? { buttons } : {}) };
  },

  noToken: (lang: Lang): OutboundMessage => ({
    text: lang === 'ta' ? 'இப்போது உங்களிடம் டோக்கன் இல்லை.' : "You don't have a token right now.",
    buttons: [{ id: ID.REGISTER, title: lang === 'ta' ? 'வரிசையில் சேர' : 'Join the queue' }],
  }),

  cancelledEarlier: (lang: Lang, number: number): OutboundMessage => ({
    text: lang === 'ta' ? `உங்கள் டோக்கன் ${number} ரத்து செய்யப்பட்டது.` : `Your token ${number} was cancelled.`,
    buttons: [{ id: ID.REGISTER, title: lang === 'ta' ? 'புதிய டோக்கன்' : 'Get a new token' }],
  }),

  confirmCancel: (lang: Lang, number: number): OutboundMessage => ({
    text:
      lang === 'ta'
        ? `டோக்கன் ${number}-ஐ ரத்து செய்யவா? வரிசையில் உங்கள் இடம் போய்விடும்.`
        : `Cancel token ${number}? You will lose your place in the queue.`,
    buttons: [
      { id: ID.CANCEL_YES, title: lang === 'ta' ? 'ஆம், ரத்து செய்' : 'Yes, cancel' },
      { id: ID.CANCEL_NO, title: lang === 'ta' ? 'இல்லை, வேண்டாம்' : 'No, keep it' },
    ],
  }),

  keptToken: (lang: Lang, number: number): OutboundMessage => ({
    text: lang === 'ta' ? `சரி, டோக்கன் ${number} தொடர்கிறது.` : `OK, token ${number} is still in the queue.`,
  }),

  cancelled: (lang: Lang, number: number): OutboundMessage => ({
    text:
      lang === 'ta'
        ? `உங்கள் டோக்கன் ${number} ரத்து செய்யப்பட்டது. விரைவில் உங்களைச் சந்திப்போம்!`
        : `Your token ${number} has been cancelled. Hope to see you soon!`,
  }),

  alreadySeated: (lang: Lang): OutboundMessage => ({
    text: lang === 'ta' ? 'நீங்கள் ஏற்கனவே அமர்ந்துள்ளீர்கள். எங்கள் ஊழியரிடம் பேசவும்.' : 'You are already seated. Please speak to our staff.',
  }),

  position: (lang: Lang, number: number, position: number): OutboundMessage => ({
    text:
      position === 1
        ? lang === 'ta'
          ? `டோக்கன் ${number}: அடுத்தது நீங்கள்தான்! நுழைவாயில் அருகே வரவும்.`
          : `Token ${number}: you're next! Please come near the entrance.`
        : lang === 'ta'
          ? `டோக்கன் ${number}: வரிசையில் இப்போது உங்கள் இடம் ${position}.`
          : `Token ${number}: you are now number ${position} in the queue.`,
  }),

  tableReady: (lang: Lang, number: number, seats: string): OutboundMessage => ({
    text:
      lang === 'ta'
        ? `டோக்கன் ${number}: உங்கள் மேஜை தயார் — ${seats}. நுழைவாயிலுக்கு வந்து இந்தச் செய்தியைக் காட்டவும்.`
        : `Token ${number}: your table is ready — ${seats}. Please come to the entrance and show this message.`,
  }),

  enjoyMeal: (lang: Lang): OutboundMessage => ({
    text: lang === 'ta' ? 'இனிதே உணவருந்துங்கள்! 🙏' : 'Enjoy your meal! 🙏',
  }),

  changeRequested: (lang: Lang): OutboundMessage => ({
    text:
      lang === 'ta'
        ? 'உங்கள் கோரிக்கை ஊழியர்களுக்கு அனுப்பப்பட்டது. வரிசையில் உங்கள் இடம் மாறாது. பதிலை விரைவில் தெரிவிப்போம்.'
        : 'Your request has been sent to staff. Your place in the queue stays the same. We will let you know.',
  }),

  changePending: (lang: Lang): OutboundMessage => ({
    text: lang === 'ta' ? 'உங்கள் மாற்றக் கோரிக்கை ஏற்கனவே ஊழியர்களிடம் உள்ளது.' : 'You already have a change request waiting for staff.',
  }),

  changeApproved: (lang: Lang, partySize: number, sharing: boolean): OutboundMessage => ({
    text:
      lang === 'ta'
        ? `உங்கள் மாற்றம் ஏற்கப்பட்டது: ${peopleText(lang, partySize)}${partySize <= 3 ? `, பகிர்வு: ${yesNo(lang, sharing)}` : ''}.`
        : `Staff approved your change: ${peopleText(lang, partySize)}${partySize <= 3 ? `, sharing: ${yesNo(lang, sharing)}` : ''}.`,
  }),

  changeDeclined: (lang: Lang): OutboundMessage => ({
    text:
      lang === 'ta'
        ? 'அந்த மாற்றத்தைச் செய்ய முடியவில்லை. நுழைவாயிலில் ஊழியரிடம் பேசவும்.'
        : 'Staff could not make that change. Please speak to staff at the entrance.',
  }),

  cannotChangeNow: (lang: Lang): OutboundMessage => ({
    text:
      lang === 'ta'
        ? 'உங்கள் மேஜை ஏற்கனவே ஒதுக்கப்பட்டுள்ளது. மாற்றத்திற்கு நுழைவாயிலில் ஊழியரிடம் பேசவும்.'
        : 'Your table has already been given. Please speak to staff at the entrance for changes.',
  }),

  /** Emergency closure notice to every active customer (Q59). */
  emergency: (lang: Lang, number: number, status: StatusKind): OutboundMessage => ({
    text:
      lang === 'ta'
        ? `முக்கிய அறிவிப்பு: அவசர நிலை காரணமாக ${RESTAURANT_NAME.ta} தற்போது மூடப்பட்டுள்ளது.\nஉங்கள் டோக்கன் ${number} (${STATUS.ta[status]}) பாதுகாக்கப்பட்டுள்ளது.\nஉதவிக்கு நுழைவாயிலில் எங்கள் ஊழியரிடம் பேசவும்.`
        : `Important: ${RESTAURANT_NAME.en} is closed because of an emergency.\nYour token ${number} (${STATUS.en[status]}) is kept.\nPlease speak to our staff at the entrance for help.`,
  }),

  languageSet: (lang: Lang): OutboundMessage =>
    T.menu(lang, lang === 'ta' ? 'மொழி: தமிழ். என்ன செய்ய விரும்புகிறீர்கள்?' : 'Language: English. What would you like to do?'),
};
