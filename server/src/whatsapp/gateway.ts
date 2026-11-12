import type { OutboundMessage } from './types.js';

export type SendResult = { providerMessageId: string | null };

/** A template by name and language code; our own templates, or Meta's ready-made ones such as hello_world. */
export type TemplateMessage = { name: string; language: string; params: string[] };

/**
 * Where WhatsApp messages actually go: the built-in simulator, or Meta's
 * WhatsApp Cloud API. Both take the same messages, so switching is a setting.
 */
export interface WhatsAppGateway {
  readonly name: 'simulator' | 'meta';
  /** A free-form message (only within 24 hours of the customer's last message). */
  send(phone: string, message: OutboundMessage): Promise<SendResult>;
  /** An approved template (allowed outside the 24-hour window, with consent). */
  sendTemplate(phone: string, template: TemplateMessage): Promise<SendResult>;
}

/** Built-in simulator: "sending" just tells the simulator screen to show the message. */
export class SimulatorGateway implements WhatsAppGateway {
  readonly name = 'simulator';
  constructor(private readonly onDelivered: (phone: string) => void = () => {}) {}
  async send(phone: string) {
    this.onDelivered(phone);
    return { providerMessageId: null };
  }
  async sendTemplate(phone: string) {
    this.onDelivered(phone);
    return { providerMessageId: null };
  }
}

export type MetaConfig = { accessToken: string; phoneNumberId: string; graphVersion: string };

/** WhatsApp Cloud API wants numbers as digits only, with country code: 919876543210. */
const toWaId = (phone: string) => phone.replace(/\D/g, '');

/**
 * Meta WhatsApp Cloud API. Messages are POSTed to the phone number's /messages
 * endpoint; Meta returns a message id ("wamid…") used to match delivery receipts.
 */
export class MetaCloudGateway implements WhatsAppGateway {
  readonly name = 'meta';
  constructor(
    private readonly config: MetaConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  /** Builds the request body for a free-form message (exported for tests). */
  static payload(phone: string, m: OutboundMessage) {
    const base = { messaging_product: 'whatsapp', recipient_type: 'individual', to: toWaId(phone) };
    if (m.buttons?.length) {
      return {
        ...base,
        type: 'interactive',
        interactive: {
          type: 'button',
          body: { text: m.text },
          action: { buttons: m.buttons.map((b) => ({ type: 'reply', reply: { id: b.id, title: b.title } })) },
        },
      };
    }
    if (m.list) {
      return {
        ...base,
        type: 'interactive',
        interactive: {
          type: 'list',
          body: { text: m.text },
          action: {
            button: m.list.button,
            sections: [{ rows: m.list.rows.map((r) => ({ id: r.id, title: r.title, ...(r.description ? { description: r.description } : {}) })) }],
          },
        },
      };
    }
    return { ...base, type: 'text', text: { body: m.text, preview_url: false } };
  }

  static templatePayload(phone: string, t: TemplateMessage) {
    return {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: toWaId(phone),
      type: 'template',
      template: {
        name: t.name,
        language: { code: t.language },
        ...(t.params.length ? { components: [{ type: 'body', parameters: t.params.map((p) => ({ type: 'text', text: p })) }] } : {}),
      },
    };
  }

  async send(phone: string, message: OutboundMessage) {
    return this.post(MetaCloudGateway.payload(phone, message));
  }

  async sendTemplate(phone: string, template: TemplateMessage) {
    return this.post(MetaCloudGateway.templatePayload(phone, template));
  }

  /** Which number the access token sends from; also proves the token still works. */
  async account(): Promise<MetaAccount> {
    const data = await this.request<{ display_phone_number?: string; verified_name?: string; quality_rating?: string }>(
      'GET',
      `${this.config.phoneNumberId}?fields=display_phone_number,verified_name,quality_rating`,
    );
    return { phoneNumber: data.display_phone_number ?? null, name: data.verified_name ?? null, quality: data.quality_rating ?? null };
  }

  /** Templates on the WhatsApp Business Account, with Meta's review status. */
  async templates(businessAccountId: string): Promise<MetaTemplateStatus[]> {
    const data = await this.request<{ data?: { name: string; language: string; status: string; rejected_reason?: string }[] }>(
      'GET',
      `${businessAccountId}/message_templates?fields=name,language,status,rejected_reason&limit=200`,
    );
    return (data.data ?? []).map((t) => ({ name: t.name, language: t.language, status: t.status, rejectedReason: t.rejected_reason ?? null }));
  }

  private async post(body: object): Promise<SendResult> {
    const data = await this.request<{ messages?: { id: string }[] }>('POST', `${this.config.phoneNumberId}/messages`, body);
    return { providerMessageId: data.messages?.[0]?.id ?? null };
  }

  private async request<T>(method: 'GET' | 'POST', path: string, body?: object): Promise<T> {
    const res = await this.fetchImpl(`https://graph.facebook.com/${this.config.graphVersion}/${path}`, {
      method,
      headers: { Authorization: `Bearer ${this.config.accessToken}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = (await res.json().catch(() => ({}))) as T & { error?: { message?: string; code?: number } };
    if (!res.ok) throw new WhatsAppApiError(res.status, data.error?.code, describeMetaError(res.status, data.error));
    return data;
  }
}

/** Meta answered, but refused the request. `code` is Meta's error code, for example 131030. */
export class WhatsAppApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: number | undefined,
    message: string,
  ) {
    super(message);
    this.name = 'WhatsAppApiError';
  }
}

export type MetaAccount = { phoneNumber: string | null; name: string | null; quality: string | null };
export type MetaTemplateStatus = { name: string; language: string; status: string; rejectedReason: string | null };

/** Meta's error, plus what to do about the common ones. Never includes the access token. */
export function describeMetaError(status: number, error?: { message?: string; code?: number }) {
  const base = `WhatsApp API ${status}${error?.code ? ` (code ${error.code})` : ''}: ${error?.message ?? 'request failed'}`;
  if (error?.code === 190) return `${base} — the access token has expired or is wrong. Create a new one and put it in the settings file.`;
  if (error?.code === 131030) return `${base} — with Meta's test number, add this phone to the test recipient list in the Meta app first.`;
  return base;
}
