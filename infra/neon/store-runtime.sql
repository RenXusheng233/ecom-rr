-- Run once as the migration owner in a fresh, migrated Store API database.
-- This creates a role without a password. After COMMIT, follow
-- apps/store-api/README.md (Set up the runtime role) to initialize a temporary
-- password with NOLOGIN, reset it in Neon, then enable LOGIN.
-- Prisma includes the default role when registering a customer. Only the
-- operator can change an existing account's role with these grants.
BEGIN;
CREATE ROLE store_runtime LOGIN;
GRANT USAGE ON SCHEMA public TO store_runtime;
GRANT USAGE ON SEQUENCE public."Category_id_seq", public."Product_id_seq" TO store_runtime;
GRANT SELECT, INSERT, UPDATE ON
  public."Product", public."Category", public."CheckoutAttempt", public."Order",
  public."StripeWebhookInboxEvent", public."StripeRefund", public."StripeDispute",
  public."AuthSession" TO store_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public."AuthRateLimit", public."RegistrationAttempt" TO store_runtime;
GRANT DELETE ON public."Category" TO store_runtime;
GRANT SELECT,
  INSERT (id, username, role, "passwordHash", "recoveryCodeHash", "recoveryCodeUpdatedAt", "createdAt", "updatedAt"),
  UPDATE ("passwordHash", "recoveryCodeHash", "recoveryCodeUpdatedAt", "disabledAt", "updatedAt")
  ON public."Account" TO store_runtime;
COMMIT;
