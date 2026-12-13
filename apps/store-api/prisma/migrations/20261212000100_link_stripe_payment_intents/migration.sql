BEGIN;

ALTER TABLE "CheckoutAttempt" ADD COLUMN "stripePaymentIntentId" TEXT;

CREATE UNIQUE INDEX "CheckoutAttempt_stripePaymentIntentId_key" ON "CheckoutAttempt"("stripePaymentIntentId");

COMMIT;
