import type { CreditPackage } from '@promeethub/types';
import { CREDIT_PACKAGES } from '@promeethub/shared';
import { createHmac } from 'node:crypto';
import { env } from '../config/env.js';

export interface PaymentOrderResult {
  providerRef: string;
  status: 'COMPLETED' | 'PENDING' | 'FAILED';
  checkoutUrl?: string;
  externalReference?: string;
}

export interface PaymentProvider {
  readonly name: string;
  createOrder(params: {
    userId: string;
    orderId: string;
    packageId: string;
    credits: number;
    amountUsdCents: number;
  }): Promise<PaymentOrderResult>;
  getPackages(): CreditPackage[];
  verifyWebhook?(payload: unknown, signature?: string, requestId?: string): Promise<boolean>;
}

/**
 * Amount actually charged by the provider, in its currency units.
 * Package prices are stored in USD cents; UYU charges convert via MERCADOPAGO_UYU_PER_USD.
 */
export function providerChargeAmount(amountUsdCents: number): number {
  const usd = amountUsdCents / 100;
  if (env.MERCADOPAGO_CURRENCY === 'UYU') {
    return Math.round(usd * env.MERCADOPAGO_UYU_PER_USD * 100) / 100;
  }
  return usd;
}

/** First entry of WEB_ORIGIN — it may be a comma list; CORS handles the rest. */
function webOrigin(): string {
  const first = env.WEB_ORIGIN.split(',')[0]?.trim() ?? '';
  try {
    return new URL(first).origin;
  } catch {
    throw new Error('WEB_ORIGIN is not a valid URL — cannot build Mercado Pago back_urls');
  }
}

/** Absolute http(s) URL or a clear internal error — never send junk to MP. */
function httpUrl(raw: string, label: string): string {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('bad protocol');
    return u.toString();
  } catch {
    throw new Error(`Invalid ${label} for Mercado Pago — check the corresponding env var`);
  }
}

function webhookUrl(provider: string): string {
  const raw = env.PAYMENTS_WEBHOOK_URL ?? `${env.API_PUBLIC_URL}/api/v1/payments/webhooks/${provider}`;
  return httpUrl(raw, 'PAYMENTS_WEBHOOK_URL');
}

function backUrl(kind: 'success' | 'failure' | 'pending'): string {
  const configured = kind === 'success' ? env.PAYMENTS_SUCCESS_URL
    : kind === 'failure' ? env.PAYMENTS_FAILURE_URL
    : env.PAYMENTS_PENDING_URL;
  const label = `PAYMENTS_${kind.toUpperCase()}_URL`;
  const raw = configured ?? `${webOrigin()}/settings/coins?payment=${kind}`;
  return httpUrl(raw, label);
}

/**
 * DEMO provider — credits purchases without real money.
 * Real providers must be integrated only after commercial/legal approval (spec §6.5).
 */
class DemoPaymentProvider implements PaymentProvider {
  readonly name = 'demo';

  async createOrder(params: {
    userId: string;
    orderId: string;
    packageId: string;
    credits: number;
    amountUsdCents: number;
  }): Promise<PaymentOrderResult> {
    if (env.NODE_ENV === 'production') {
      throw new Error('Demo payments are disabled in production');
    }
    return {
      providerRef: `demo_${params.orderId}`,
      status: 'COMPLETED',
    };
  }

  getPackages(): CreditPackage[] {
    return CREDIT_PACKAGES.map((p) => ({
      id: p.id,
      credits: p.credits,
      priceUsdCents: p.priceUsdCents,
      label: p.label,
      active: true,
    }));
  }
}

class MercadoPagoProvider implements PaymentProvider {
  readonly name = 'mercadopago';

  async createOrder(params: {
    userId: string;
    orderId: string;
    packageId: string;
    credits: number;
    amountUsdCents: number;
  }): Promise<PaymentOrderResult> {
    if (!env.MERCADOPAGO_ACCESS_TOKEN) {
      throw new Error('MERCADOPAGO_ACCESS_TOKEN is not configured');
    }
    const amount = providerChargeAmount(params.amountUsdCents);
    const response = await fetch('https://api.mercadopago.com/checkout/preferences', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.MERCADOPAGO_ACCESS_TOKEN}`,
        'Content-Type': 'application/json',
        'X-Idempotency-Key': params.orderId,
      },
      body: JSON.stringify({
        external_reference: params.orderId,
        notification_url: webhookUrl(this.name),
        auto_return: 'approved',
        statement_descriptor: 'ProMeetHub',
        items: [{
          id: params.packageId,
          title: `${params.credits} monedas ProMeetHub`,
          description: 'Creditos virtuales para funcionalidades de ProMeetHub',
          quantity: 1,
          unit_price: amount,
          currency_id: env.MERCADOPAGO_CURRENCY,
        }],
        metadata: { orderId: params.orderId, userId: params.userId, packageId: params.packageId },
        back_urls: {
          success: backUrl('success'),
          failure: backUrl('failure'),
          pending: backUrl('pending'),
        },
      }),
    });
    if (!response.ok) {
      // Surface Mercado Pago's own error (message/cause) — it never echoes credentials.
      const detail = await response.text().catch(() => '');
      let mpMessage = '';
      try {
        const parsed = JSON.parse(detail) as { message?: string; error?: string; cause?: { code?: string; description?: string }[] };
        mpMessage = [parsed.message ?? parsed.error, ...(parsed.cause ?? []).map((c) => `${c.code ?? ''}: ${c.description ?? ''}`.trim())]
          .filter(Boolean).join(' | ');
      } catch { /* non-JSON body */ }
      throw new Error(
        `Mercado Pago preference failed: ${response.status}${mpMessage ? ` — ${mpMessage.slice(0, 300)}` : ''}`,
      );
    }
    const preference = await response.json() as { id: string; init_point: string; sandbox_init_point?: string };
    return {
      providerRef: preference.id,
      externalReference: params.orderId,
      status: 'PENDING',
      checkoutUrl: env.NODE_ENV === 'production' ? preference.init_point : (preference.sandbox_init_point ?? preference.init_point),
    };
  }

  getPackages(): CreditPackage[] {
    return CREDIT_PACKAGES.map((p) => ({
      id: p.id,
      credits: p.credits,
      priceUsdCents: p.priceUsdCents,
      label: p.label,
      active: true,
    }));
  }

  async verifyWebhook(payload: unknown, signature?: string, requestId?: string): Promise<boolean> {
    if (!env.MERCADOPAGO_WEBHOOK_SECRET) return false;
    const body = payload as { data?: { id?: string } };
    const paymentId = body.data?.id;
    if (!paymentId || !signature) return false;
    const parts = Object.fromEntries(signature.split(',').map((part) => {
      const [key, value] = part.trim().split('=');
      return [key, value];
    }));
    const manifest = `id:${paymentId};request-id:${requestId ?? ''};ts:${parts.ts};`;
    const expected = createHmac('sha256', env.MERCADOPAGO_WEBHOOK_SECRET).update(manifest).digest('hex');
    return parts.v1 === expected;
  }
}

export const payments: PaymentProvider = env.PAYMENTS_MODE === 'mercadopago'
  ? new MercadoPagoProvider()
  : new DemoPaymentProvider();
