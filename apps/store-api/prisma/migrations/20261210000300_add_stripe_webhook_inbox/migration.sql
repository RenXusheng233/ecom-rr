CREATE TABLE "StripeWebhookInboxEvent" (
    "id" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "stripeSessionId" TEXT,
    "stripeCreatedAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StripeWebhookInboxEvent_pkey" PRIMARY KEY ("id")
);
