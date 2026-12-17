BEGIN;

ALTER TABLE "Account"
    ADD COLUMN "username" TEXT,
    ALTER COLUMN "email" DROP NOT NULL;

-- Give pre-existing local accounts opaque names without exposing email or owner IDs.
UPDATE "Account"
SET "username" = 'local-' || left(replace(gen_random_uuid()::text, '-', ''), 24);

ALTER TABLE "Account"
    ALTER COLUMN "username" SET NOT NULL,
    ADD CONSTRAINT "Account_username_canonical" CHECK (
        "username" COLLATE "C" ~ '^[a-z0-9_-]{4,30}$'
        AND "username" NOT IN ('admin', 'root', 'system')
    ),
    ADD CONSTRAINT "Account_verified_email_present" CHECK (
        "emailVerifiedAt" IS NULL OR "email" IS NOT NULL
    );

CREATE UNIQUE INDEX "Account_username_key" ON "Account"("username");

COMMIT;
