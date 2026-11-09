/**
 * WhatsApp message templates (Meta "utility" category). A business may message
 * someone outside the 24-hour window only with an approved template, and only
 * if they agreed (walk-ins asked by staff). Each template must be created in
 * WhatsApp Manager with exactly these names, languages and texts; {{1}}, {{2}}…
 * are filled in when sending. See docs/phase7-whatsapp-setup.md.
 */
import type { Lang } from './types.js';

export type TemplateName = 'arya_token_registered' | 'arya_table_ready' | 'arya_token_cancelled' | 'arya_emergency_closure';

export const TEMPLATES: Record<TemplateName, { params: string[]; text: Record<Lang, string> }> = {
  arya_token_registered: {
    params: ['token number', 'number of people', 'place in queue'],
    text: {
      en: 'Welcome to Nagerkovil Arya Bhavan. Your token number is {{1}} for {{2}} people. You are number {{3}} in the queue. We will message you here when your table is ready.',
      ta: 'நாகர்கோவில் ஆர்யா பவனுக்கு வரவேற்கிறோம். {{2}} பேருக்கான உங்கள் டோக்கன் எண் {{1}}. வரிசையில் உங்கள் இடம் {{3}}. உங்கள் மேஜை தயாரானதும் இங்கே செய்தி அனுப்புவோம்.',
    },
  },
  arya_table_ready: {
    params: ['token number', 'table'],
    text: {
      en: 'Token {{1}}: your table is ready — {{2}}. Please come to the entrance and show this message.',
      ta: 'டோக்கன் {{1}}: உங்கள் மேஜை தயார் — {{2}}. நுழைவாயிலுக்கு வந்து இந்தச் செய்தியைக் காட்டவும்.',
    },
  },
  arya_token_cancelled: {
    params: ['token number'],
    text: {
      en: 'Your token {{1}} at Nagerkovil Arya Bhavan has been cancelled. Hope to see you soon!',
      ta: 'நாகர்கோவில் ஆர்யா பவனில் உங்கள் டோக்கன் {{1}} ரத்து செய்யப்பட்டது. விரைவில் உங்களைச் சந்திப்போம்!',
    },
  },
  arya_emergency_closure: {
    params: ['token number', 'status'],
    text: {
      en: 'Important: Nagerkovil Arya Bhavan is closed because of an emergency. Your token {{1}} ({{2}}) is kept. Please speak to our staff at the entrance for help.',
      ta: 'முக்கிய அறிவிப்பு: அவசர நிலை காரணமாக நாகர்கோவில் ஆர்யா பவன் தற்போது மூடப்பட்டுள்ளது. உங்கள் டோக்கன் {{1}} ({{2}}) பாதுகாக்கப்பட்டுள்ளது. உதவிக்கு நுழைவாயிலில் எங்கள் ஊழியரிடம் பேசவும்.',
    },
  },
};

/** A template to fall back on when the customer is outside the 24-hour window. */
export type TemplateRef = { name: TemplateName; language: Lang; params: string[] };

/** The text a template produces, for the simulator and the message history. */
export function renderTemplate(t: TemplateRef) {
  return TEMPLATES[t.name].text[t.language].replace(/\{\{(\d+)\}\}/g, (_, i: string) => t.params[Number(i) - 1] ?? '');
}
