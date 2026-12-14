ALTER TABLE "Account"
    ADD COLUMN "recoveryCodeHash" BYTEA,
    ADD COLUMN "recoveryCodeUpdatedAt" TIMESTAMP(3),
    ADD CONSTRAINT "Account_customer_recovery_code" CHECK (
        ("recoveryCodeHash" IS NULL AND "recoveryCodeUpdatedAt" IS NULL)
        OR (
            "role" = 'CUSTOMER'
            AND "recoveryCodeHash" IS NOT NULL
            AND octet_length("recoveryCodeHash") = 32
            AND "recoveryCodeUpdatedAt" IS NOT NULL
        )
    );
