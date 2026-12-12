## 3D

- [ ] Build the 3D try-on feature with Next.js, React Three Fiber, Drei (`useTexture`), and Zustand.

## Store API refactoring roadmap

Store API handles the catalog, checkout, payment events, and orders in one PostgreSQL database. The current setup has been verified locally and in the Stripe sandbox. The old databases are retained as an archive. [Legacy migration notes](./migration.md)

### Completed

- [x] Retire the legacy product, payment, and order services and remove their Kafka and MongoDB dependencies. Start the storefront, Admin, Store API, and Clerk-backed user management with `pnpm dev`. [Local setup](./README.md#local-development)
- [x] Serve products and categories through Store API. Admin can create and edit both, and archive or restore products. Archiving hides a product from the storefront, and restoring it brings it back at the same URL. [Catalog management](./apps/store-api/README.md#manage-the-catalog-in-admin)
- [x] Calculate checkout totals from current PostgreSQL prices. Save the amount, item snapshot, and idempotency details before calling Stripe. Within the safe retry window, Store API can recover a Session that Stripe created before the local write succeeded. [Checkout tests](./apps/store-api/test/checkout-session.integration.test.ts)
- [x] Verify Stripe webhook signatures, deduplicate by event ID, and persist events in PostgreSQL. For paid checkouts, create the order and mark the event processed in a single transaction. [Order confirmation](./apps/store-api/README.md#confirm-orders-from-stripe-events)
- [x] Show customers their own orders and give admins access to the order list and dashboard. **Payment Issues** shows events scheduled for retry or flagged for manual review. [Admin and order tests](./apps/store-api/test/admin-catalog.integration.test.ts)
- [x] Verify a Stripe sandbox payment in the browser with Stripe CLI. The storefront and Admin showed the same order and amount. Replaying the webhook left one inbox record and one order. Local PostgreSQL tests cover worker restart and transaction rollback. [Browser test procedure](./apps/store-api/README.md#test-checkout-and-orders-in-the-browser) · [Order confirmation tests](./apps/store-api/test/order-confirmation.integration.test.ts)

### Next stage for refund and dispute tracking

Issue refunds and handle disputes in Stripe Dashboard during this stage. Store API syncs both to the order views. The full sandbox walkthrough is the remaining check. [Browser test procedure](./apps/store-api/README.md#test-checkout-and-orders-in-the-browser)

1. [x] **Link orders to Stripe PaymentIntents.** Add a nullable, unique PaymentIntent ID to `CheckoutAttempt` in an additive PostgreSQL migration. Save it in the transaction that confirms a new order. For existing Store API orders, verify the sandbox account and payment against the saved Checkout Session before filling in the link. Send events with an unverified payment link to **Payment Issues**.
2. [x] **Sync refunds.** Save each refund by its Stripe Refund ID and track pending, successful, failed, and canceled refunds. Count successful refunds once toward the refunded total and keep the original order amount. Show the result on the order pages.
3. [x] **Sync disputes.** Track each dispute by its Stripe Dispute ID through opening, updates, and closure. Show a summary to customers and the Stripe status to Admin. [Dispute tracking](./apps/store-api/README.md#track-stripe-disputes)
4. [ ] **Verify the workflow in the sandbox.** Extend the Stripe CLI listener's event list and reuse the PostgreSQL webhook inbox and automatic retries. Commit each status update and its processed event together. Test partial and full refunds, failed or canceled refunds, dispute closure, duplicate and out-of-order events, transaction failure and retry, and links for existing orders. Compare the resulting order views in the storefront and Admin.

This stage uses the existing environment variables. If the Stripe CLI listener uses a different signing secret, update `STRIPE_WEBHOOK_SECRET` in `apps/store-api/.env` and restart Store API.

### Backlog

- [ ] **Long-outage checkout recovery.** Before accepting live payments, document how to investigate a paid checkout with no order and locate its original Session. Store API already returns `CHECKOUT_RECONCILIATION_REQUIRED` when an unresolved checkout exceeds the safe retry window. Automate recovery when manual investigation becomes a recurring task. [Checkout retry guard](./apps/store-api/src/modules/checkout/checkout-session.service.ts)
- [ ] **Reconciliation and controlled replay.** Add a workflow to record manual findings, reconcile differences, and replay selected events when payment investigations become routine. Build on the PostgreSQL inbox and **Payment Issues**.
- [ ] **Refund and cancel controls in Admin.** Revisit when doing these things in Stripe Dashboard becomes a recurring bottleneck. Include authorization, amount validation, idempotency, and an audit trail.
- [ ] **SKU inventory.** Add reservations when selling limited stock. Reserve before payment, deduct on successful payment, and release when payment fails or the Session expires.
- [ ] **Fulfillment and shipping.** Add independent shipment states when orders need to be tracked in the app. Define compensation rules around the actual payment and shipping workflows.
- [ ] **Monitoring and audit.** Before accepting live payments, add a basic alert for paid checkouts with no confirmed order. Add measures for webhook delay, the oldest pending event, retries, and reconciliation results as needed. Revisit OpenTelemetry, structured log redaction, and audit retention based on operational needs.
- [ ] **CI integration tests.** When automated regression checks would help, run the existing suite against a dedicated PostgreSQL instance in CI. Keep coverage for webhook replay, transaction rollback, and worker restart.
- [ ] **Accounts and permissions.** Use a separate branch for replacing Clerk with application-managed accounts, sessions, and permissions. Verify user ID mapping and access to existing orders before switching.
