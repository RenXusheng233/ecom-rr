## 3D

- [ ] Build the 3D try-on feature with Next.js, React Three Fiber, Drei (`useTexture`), and Zustand.

## Storefront and Admin UX

- [ ] **13.2.1 — Storefront account and avatars.** Show a default avatar in the header and let customers choose from a small set of built-in icons on [My account](./apps/client/src/app/account/page.tsx). Preview the selection there and keep the header in sync. Decide how to save the preference across devices before changing the account schema.
- [ ] **Account page layout.** Group profile settings, order history and account security. Keep password changes, recovery codes and sign-out easy to find. Preserve the separate security settings for administrators.

## Store API refactoring roadmap

Store API handles the catalog, checkout, payment events, and orders in one PostgreSQL database. The current setup has been verified locally and in the Stripe sandbox. The old databases are retained as an archive. [Legacy migration notes](./migration.md)

### Completed

- [x] Use Store API accounts and separate sessions for the storefront and Admin. Customers can register and recover access with a recovery code. Admin can disable and reactivate customers. Administrator provisioning and role changes use [operator commands](./apps/store-api/README.md#operator-commands).
- [x] Retire the legacy product, payment, order and authentication services. Start the storefront, Admin and Store API with `pnpm dev`. Local development uses PostgreSQL without Kafka, MongoDB or Clerk. [Local setup](./README.md#local-development)
- [x] Serve products and categories through Store API. Admin can create and edit both, and archive or restore products. Archiving hides a product from the storefront, and restoring it brings it back at the same URL. [Catalog management](./apps/store-api/README.md#manage-the-catalog-in-admin)
- [x] Calculate checkout totals from current PostgreSQL prices. Save the amount, item snapshot, and idempotency details before calling Stripe. Within the safe retry window, Store API can recover a Session that Stripe created before the local write succeeded. [Checkout tests](./apps/store-api/test/checkout-session.integration.test.ts)
- [x] **Long-outage checkout recovery.** Direct customers to their orders when payment needs investigation. Document how to locate the original Stripe Session, verify the payment and inspect the webhook inbox. [Investigation guide](./apps/store-api/README.md#investigate-a-payment-with-no-order)
- [x] Verify Stripe webhook signatures, deduplicate by event ID, and persist events in PostgreSQL. For paid checkouts, create the order and mark the event processed in a single transaction. [Order confirmation](./apps/store-api/README.md#confirm-orders-from-stripe-events)
- [x] Show customers their own orders and give admins access to the order list and dashboard. **Payment Issues** shows events scheduled for retry or flagged for manual review. [Admin and order tests](./apps/store-api/test/admin-catalog.integration.test.ts)
- [x] Verify a Stripe sandbox payment in the browser with Stripe CLI. The storefront and Admin showed the same order and amount. Replaying the webhook left one inbox record and one order. Local PostgreSQL tests cover worker restart and transaction rollback. [Browser test procedure](./apps/store-api/README.md#test-checkout-and-orders-in-the-browser) · [Order confirmation tests](./apps/store-api/test/order-confirmation.integration.test.ts)

### Refund and dispute tracking

Issue refunds and handle disputes in Stripe Dashboard. Store API syncs both to the order views. [Browser test procedure](./apps/store-api/README.md#test-checkout-and-orders-in-the-browser)

1. [x] **Link orders to Stripe PaymentIntents.** Add a nullable, unique PaymentIntent ID to `CheckoutAttempt` in an additive PostgreSQL migration. Save it in the transaction that confirms a new order. For existing Store API orders, verify the sandbox account and payment against the saved Checkout Session before filling in the link. Send events with an unverified payment link to **Payment Issues**.
2. [x] **Sync refunds.** Save each refund by its Stripe Refund ID and track pending, successful, failed, and canceled refunds. Count successful refunds once toward the refunded total and keep the original order amount. Show the result on the order pages.
3. [x] **Sync disputes.** Track each dispute by its Stripe Dispute ID through opening, updates, and closure. Show a summary to customers and the Stripe status to Admin. [Dispute tracking](./apps/store-api/README.md#track-stripe-disputes)
4. [x] **Verify the workflow in the sandbox.** Verified checkout, partial and full refunds, an asynchronous refund failure, and dispute opening and closure with Stripe CLI and both order views. Replaying a checkout event left one order, and the PaymentIntent backfill restored a verified link for an existing test order. Replaying Stripe's refund events confirmed duplicate and out-of-order handling. The PostgreSQL integration suite covers canceled refunds, transaction rollback, and retry.

This stage uses the existing environment variables. If the Stripe CLI listener uses a different signing secret, update `STRIPE_WEBHOOK_SECRET` in `apps/store-api/.env` and restart Store API.

### Deployment

- [x] Deploy the [storefront demo](./README.md#try-the-demo), Admin and Store API to Vercel with Neon PostgreSQL, Cloudinary uploads and Stripe test payments.
- [x] Verify the [CI workflow](./.github/workflows/ci.yml) on GitHub with disposable PostgreSQL, including webhook replay, transaction rollback and worker restart tests.
- [x] Connect all three Vercel projects to GitHub, track `main` for Production, disable Preview deployments and require `validate` on `main`.
- [x] Verify the first [Git-based release](./README.md#release-workflow). Feature and `dev` pushes skip Vercel previews. Merging into `main` updates the affected apps.
- [x] [Transfer the local catalog to Neon](./apps/store-api/README.md#copy-the-local-catalog-to-neon). The hosted demo has seven categories and seven active products using 21 existing Cloudinary images. A second preview reported zero pending changes.

### Backlog

- [ ] **Reconciliation and controlled replay.** Add a workflow to record manual findings, reconcile differences, and replay selected events when payment investigations become routine. Build on the PostgreSQL inbox and **Payment Issues**.
- [ ] **Refund and cancel controls in Admin.** Revisit when doing these things in Stripe Dashboard becomes a recurring bottleneck. Include authorization, amount validation, idempotency, and an audit trail.
- [ ] **SKU inventory.** Add reservations when selling limited stock. Reserve before payment, deduct on successful payment, and release when payment fails or the Session expires.
- [ ] **Fulfillment and shipping.** Add independent shipment states when orders need to be tracked in the app. Define compensation rules around the actual payment and shipping workflows.
- [ ] **Monitoring and audit.** Before accepting live payments, add a basic alert for paid checkouts with no confirmed order. Add measures for webhook delay, the oldest pending event, retries, and reconciliation results as needed. Revisit OpenTelemetry, structured log redaction, and audit retention based on operational needs.
