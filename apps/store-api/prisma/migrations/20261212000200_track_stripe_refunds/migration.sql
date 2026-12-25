BEGIN;

CREATE TYPE "StripeRefundStatus" AS ENUM ('pending', 'requires_action', 'succeeded', 'failed', 'canceled');

CREATE TABLE "StripeRefund" (
    "id" TEXT NOT NULL,
    "orderId" UUID NOT NULL,
    "amount" BIGINT NOT NULL CHECK ("amount" > 0),
    "status" "StripeRefundStatus" NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "StripeRefund_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "StripeRefund_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "StripeRefund_orderId_status_idx" ON "StripeRefund"("orderId", "status");

ALTER TABLE "StripeWebhookInboxEvent" ADD COLUMN "stripeRefundId" TEXT;

COMMIT;
