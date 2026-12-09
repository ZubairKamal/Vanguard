import { Logger } from '@nestjs/common';

/**
 * WhatsApp Business API provider interface. Implementations:
 *  - SandboxWhatsAppProvider (default): no network, returns a fake id —
 *    used for development and tests.
 *  - CloudApiWhatsAppProvider: Meta WhatsApp Business Cloud API, enabled with
 *    WHATSAPP_PROVIDER=cloud plus WHATSAPP_ACCESS_TOKEN and
 *    WHATSAPP_PHONE_NUMBER_ID.
 */
export interface WhatsAppOutbound {
  to: string;
  body: string;
}

export interface WhatsAppSendResult {
  providerMessageId: string | null;
}

export interface WhatsAppProvider {
  readonly name: string;
  send(message: WhatsAppOutbound): Promise<WhatsAppSendResult>;
}

export const WHATSAPP_PROVIDER = 'WHATSAPP_PROVIDER';

const logger = new Logger('WhatsAppProvider');

/** Default provider: accepts every message, no network calls. */
export class SandboxWhatsAppProvider implements WhatsAppProvider {
  readonly name = 'sandbox';

  async send(message: WhatsAppOutbound): Promise<WhatsAppSendResult> {
    logger.log(`[sandbox] whatsapp -> ${message.to}: ${message.body.slice(0, 80)}`);
    return { providerMessageId: `sandbox-${Date.now()}-${Math.floor(Math.random() * 1e6)}` };
  }
}

/** Meta WhatsApp Business Cloud API (graph.facebook.com). */
export class CloudApiWhatsAppProvider implements WhatsAppProvider {
  readonly name = 'cloud';

  constructor(
    private readonly accessToken: string,
    private readonly phoneNumberId: string,
    private readonly apiVersion = 'v21.0',
  ) {}

  async send(message: WhatsAppOutbound): Promise<WhatsAppSendResult> {
    const url = `https://graph.facebook.com/${this.apiVersion}/${this.phoneNumberId}/messages`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.accessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: message.to,
        type: 'text',
        text: { body: message.body },
      }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      messages?: { id?: string }[];
      error?: { message?: string };
    };
    if (!res.ok) {
      throw new Error(`whatsapp cloud api ${res.status}: ${json.error?.message ?? 'send failed'}`);
    }
    return { providerMessageId: json.messages?.[0]?.id ?? null };
  }
}
