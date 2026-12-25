CREATE TABLE "CheckoutAttempt" (
    "id" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "clientRequestId" UUID NOT NULL,
    "requestHash" TEXT NOT NULL,
    "amountTotal" BIGINT NOT NULL,
    "currency" TEXT NOT NULL,
    "itemsSnapshot" JSONB NOT NULL,
    "stripeRequest" JSONB NOT NULL,
    "stripeSessionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CheckoutAttempt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CheckoutAttempt_userId_clientRequestId_key" ON "CheckoutAttempt"("userId", "clientRequestId");
CREATE UNIQUE INDEX "CheckoutAttempt_stripeSessionId_key" ON "CheckoutAttempt"("stripeSessionId");
