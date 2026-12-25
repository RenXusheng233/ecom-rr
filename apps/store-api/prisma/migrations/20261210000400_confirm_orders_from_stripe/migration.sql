CREATE TYPE "StripeWebhookInboxStatus" AS ENUM ('PENDING', 'PROCESSED', 'NEEDS_REVIEW');

ALTER TABLE "StripeWebhookInboxEvent"
    ADD COLUMN "status" "StripeWebhookInboxStatus" NOT NULL DEFAULT 'PENDING',
    ADD COLUMN "attemptCount" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN "processedAt" TIMESTAMP(3),
    ADD COLUMN "lastError" TEXT;

CREATE INDEX "StripeWebhookInboxEvent_status_nextAttemptAt_idx" ON "StripeWebhookInboxEvent"("status", "nextAttemptAt");

CREATE TABLE "Order" (
    "id" UUID NOT NULL,
    "checkoutAttemptId" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "amountTotal" BIGINT NOT NULL,
    "currency" TEXT NOT NULL,
    "itemsSnapshot" JSONB NOT NULL,
    "confirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Order_checkoutAttemptId_key" ON "Order"("checkoutAttemptId");

ALTER TABLE "Order" ADD CONSTRAINT "Order_checkoutAttemptId_fkey" FOREIGN KEY ("checkoutAttemptId") REFERENCES "CheckoutAttempt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
