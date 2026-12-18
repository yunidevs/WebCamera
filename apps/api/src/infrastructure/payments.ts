import type { CreditPackage } from '@vynk/types';
import { CREDIT_PACKAGES } from '@vynk/shared';

export interface PaymentOrderResult {
  providerRef: string;
  status: 'COMPLETED' | 'PENDING' | 'FAILED';
}

export interface PaymentProvider {
  readonly name: string;
  createOrder(params: {
    userId: string;
    packageId: string;
    credits: number;
    amountUsdCents: number;
  }): Promise<PaymentOrderResult>;
  getPackages(): CreditPackage[];
  verifyWebhook?(payload: unknown, signature?: string): Promise<boolean>;
}

/**
 * DEMO provider — credits purchases without real money.
 * Real providers must be integrated only after commercial/legal approval (spec §6.5).
 */
class DemoPaymentProvider implements PaymentProvider {
  readonly name = 'demo';

  async createOrder(params: {
    userId: string;
    packageId: string;
    credits: number;
    amountUsdCents: number;
  }): Promise<PaymentOrderResult> {
    return {
      providerRef: `demo_${params.userId}_${params.packageId}_${Date.now()}`,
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

export const payments: PaymentProvider = new DemoPaymentProvider();
