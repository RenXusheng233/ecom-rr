BEGIN;

CREATE TYPE "AccountRole" AS ENUM ('CUSTOMER', 'ADMIN');
CREATE TYPE "SessionScope" AS ENUM ('STOREFRONT', 'ADMIN');

CREATE TABLE "Account" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailVerifiedAt" TIMESTAMP(3),
    "passwordHash" TEXT,
    "role" "AccountRole" NOT NULL DEFAULT 'CUSTOMER',
    "disabledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Account_email_canonical" CHECK (
        "email" <> '' AND "email" = lower("email") AND "email" !~ '[[:space:]]'
    )
);

CREATE UNIQUE INDEX "Account_email_key" ON "Account"("email");

CREATE TABLE "AuthSession" (
    "id" UUID NOT NULL,
    "accountId" TEXT NOT NULL,
    "scope" "SessionScope" NOT NULL,
    "tokenHash" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "AuthSession_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AuthSession_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT "AuthSession_tokenHash_length" CHECK (octet_length("tokenHash") = 32),
    CONSTRAINT "AuthSession_expiry" CHECK ("expiresAt" > "createdAt")
);

CREATE UNIQUE INDEX "AuthSession_tokenHash_key" ON "AuthSession"("tokenHash");
CREATE INDEX "AuthSession_accountId_idx" ON "AuthSession"("accountId");
CREATE INDEX "AuthSession_expiresAt_idx" ON "AuthSession"("expiresAt");

COMMIT;
