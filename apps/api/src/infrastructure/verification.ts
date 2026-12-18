export type VerificationProviderName = 'manual' | 'stub';

export interface VerificationSubmissionResult {
  status: 'VERIFIED' | 'REJECTED' | 'PENDING';
  providerRef?: string;
  ageVerified?: boolean;
  identityVerified?: boolean;
  reason?: string;
}

export interface VerificationProvider {
  readonly name: string;
  submit(params: {
    userId: string;
    kind: 'AGE' | 'IDENTITY' | 'CREATOR';
    data?: Record<string, unknown>;
  }): Promise<VerificationSubmissionResult>;
}

/**
 * Manual/stub provider — submissions are recorded and approved/rejected by an admin.
 * Real identity verification must use a specialized provider (spec §7); documents are
 * never stored, only status + provider references.
 */
class ManualVerificationProvider implements VerificationProvider {
  readonly name = 'manual';

  async submit(params: { userId: string; kind: string }): Promise<VerificationSubmissionResult> {
    return {
      status: 'PENDING',
      providerRef: `manual_${params.userId}_${Date.now()}`,
    };
  }
}

export const verificationProvider: VerificationProvider = new ManualVerificationProvider();
