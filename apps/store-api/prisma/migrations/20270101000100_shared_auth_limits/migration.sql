CREATE TABLE "AuthRateLimit" (
    "key" TEXT PRIMARY KEY,
    "count" INTEGER NOT NULL DEFAULT 0,
    "pending" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "AuthRateLimit_nonnegative" CHECK ("count" >= 0 AND "pending" >= 0)
);
CREATE INDEX "AuthRateLimit_expiresAt_idx" ON "AuthRateLimit" ("expiresAt");

CREATE TABLE "RegistrationAttempt" (
    "id" UUID PRIMARY KEY,
    "ipKey" TEXT NOT NULL,
    "attemptedAt" TIMESTAMPTZ(3) NOT NULL,
    "reserved" BOOLEAN NOT NULL DEFAULT true,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL
);
CREATE INDEX "RegistrationAttempt_ipKey_expiresAt_idx" ON "RegistrationAttempt" ("ipKey", "expiresAt");
CREATE INDEX "RegistrationAttempt_expiresAt_idx" ON "RegistrationAttempt" ("expiresAt");
