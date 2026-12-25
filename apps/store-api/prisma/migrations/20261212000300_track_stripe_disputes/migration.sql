BEGIN;

CREATE TYPE "StripeDisputeStatus" AS ENUM (
    'appeal_needs_response', 'appeal_under_review', 'lost', 'needs_response',
    'prevented', 'under_review', 'warning_closed', 'warning_needs_response',
    'warning_under_review', 'won'
);

CREATE TABLE "StripeDispute" (
    "id" TEXT NOT NULL,
    "orderId" UUID NOT NULL,
    "status" "StripeDisputeStatus" NOT NULL,
    "stripeCreatedAt" TIMESTAMP(3) NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "StripeDispute_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "StripeDispute_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "StripeDispute_orderId_stripeCreatedAt_id_idx" ON "StripeDispute"("orderId", "stripeCreatedAt", "id");

ALTER TABLE "StripeWebhookInboxEvent" ADD COLUMN "stripeDisputeId" TEXT;

COMMIT;
