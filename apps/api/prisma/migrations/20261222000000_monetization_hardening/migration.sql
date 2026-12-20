ALTER TABLE "PrivateSession"
ADD COLUMN "billingStartedAt" TIMESTAMP(3),
ADD COLUMN "billingPausedAt" TIMESTAMP(3),
ADD COLUMN "lastBilledAt" TIMESTAMP(3);

CREATE TABLE "PrivateSessionBillingRecord" (
    "id" UUID NOT NULL,
    "privateSessionId" UUID NOT NULL,
    "intervalStart" TIMESTAMP(3) NOT NULL,
    "intervalEnd" TIMESTAMP(3) NOT NULL,
    "secondsBilled" INTEGER NOT NULL,
    "creditsBilled" INTEGER NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PrivateSessionBillingRecord_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PrivateSessionBillingRecord_idempotencyKey_key"
ON "PrivateSessionBillingRecord"("idempotencyKey");
CREATE INDEX "PrivateSessionBillingRecord_privateSessionId_createdAt_idx"
ON "PrivateSessionBillingRecord"("privateSessionId", "createdAt");

ALTER TABLE "PrivateSessionBillingRecord"
ADD CONSTRAINT "PrivateSessionBillingRecord_privateSessionId_fkey"
FOREIGN KEY ("privateSessionId") REFERENCES "PrivateSession"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PaymentOrder"
ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'UYU',
ADD COLUMN "externalReference" TEXT,
ADD COLUMN "expiresAt" TIMESTAMP(3),
ADD COLUMN "webhookCount" INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX "PaymentOrder_externalReference_key"
ON "PaymentOrder"("externalReference");

CREATE TABLE "PaymentEvent" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "providerEventId" TEXT,
    "payloadHash" TEXT NOT NULL,
    "processed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PaymentEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PaymentEvent_provider_providerEventId_key"
ON "PaymentEvent"("provider", "providerEventId");
CREATE INDEX "PaymentEvent_orderId_createdAt_idx"
ON "PaymentEvent"("orderId", "createdAt");

ALTER TABLE "PaymentEvent"
ADD CONSTRAINT "PaymentEvent_orderId_fkey"
FOREIGN KEY ("orderId") REFERENCES "PaymentOrder"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "PlatformSetting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedBy" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PlatformSetting_pkey" PRIMARY KEY ("key")
);

CREATE INDEX "PlatformSetting_updatedAt_idx" ON "PlatformSetting"("updatedAt");
