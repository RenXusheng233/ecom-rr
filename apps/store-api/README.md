# Store API

The NestJS app owns the catalog Prisma schema and migration history.

Start the refactor PostgreSQL container and create `apps/store-api/.env` using `.env.example` as a template. Use the password you set for the container.

From the repository root, run these commands to apply the catalog migration and start the development API.

```sh
pnpm --filter store-api db:deploy
pnpm --filter store-api db:seed
pnpm --filter store-api start:dev
```

The server listens on `127.0.0.1:8004` by default. The development seed creates two sample categories and three products and can be run again.

## Test local accounts during the Clerk migration

Clerk still handles sign-in on both websites and protects the commerce routes. Store API sessions are separate. Use test addresses until existing Clerk identities have been migrated. Creating a local admin does not grant access to the current Admin dashboard.

Use Node.js 24.7+ in the 24.x series for built-in Argon2id. After applying the migrations above, run `pnpm --filter store-api db:generate` if the Prisma client has not been generated yet. The commands use the existing `STORE_DATABASE_URL`. Check the target database before making changes.

### Customer registration

Send a JSON object containing only `email` and `password` to `POST /auth/register`. Store API trims and lowercases the email. Passwords must contain 8–128 Unicode characters and cannot be entirely whitespace. Spaces in a password are preserved.

Valid requests return HTTP 202 with `{"status":"accepted"}` for both new and existing addresses. A new account starts as an unverified `CUSTOMER`. Repeating registration leaves existing credentials and permissions unchanged. Registration does not send email or start a session. The endpoint limits simultaneous password hashes per process. Add abuse prevention before exposing it publicly.

### Store API sessions

| App        | Login                    | Current session      | Guard for `me`         | Logout                    | Cookie lifetime          |
| ---------- | ------------------------ | -------------------- | ---------------------- | ------------------------- | ------------------------ |
| Storefront | `POST /auth/login`       | `GET /auth/me`       | `LocalStorefrontGuard` | `POST /auth/logout`       | `store_session`, 7 days  |
| Admin      | `POST /admin/auth/login` | `GET /admin/auth/me` | `LocalAdminGuard`      | `POST /admin/auth/logout` | `admin_session`, 8 hours |

Use `pnpm --filter store-api dev` or `start:dev` for local testing. These commands default to development mode when `NODE_ENV` is unset. Only customers connecting directly over loopback from a local storefront in development can skip email verification. An administrator must always have a verified email, even on the storefront. Use `admin:create` below for a separate Admin test account.

1. Use the same hostname for both apps and Store API during browser testing, for example `localhost` on ports 3000, 3001 and 8004. Send requests with `credentials: 'include'`. API clients must keep a cookie jar and send the exact `Origin` configured by `STORE_CHECKOUT_RETURN_ORIGIN` or `STORE_ADMIN_ORIGIN` on all six routes.
2. Send the registered `email` and `password` as JSON to the corresponding login endpoint. Login and `me` return a public session ID and account details. The secret stays in a host-only HttpOnly, SameSite=Lax cookie. Outside local development, use HTTPS for Secure cookies.
3. Verify `me` returns HTTP 200. Send an empty POST to logout and expect HTTP 204. The next `me` request should return HTTP 401. Logging out only revokes the session for that device and app.

The single-process login limiter uses one-minute windows, with five failed attempts per normalized email, 30 attempts per socket IP and four simultaneous password checks. Successful login clears the email counter. HTTP 429 means the limit was reached. Restarting the process resets counters. Review client IP handling and shared limits before deploying behind a proxy or running multiple instances.

### Authorization during migration

Each guard checks the request origin and current database session. The storefront guard sets the customer ID from the authenticated account. The Admin guard requires a separate Admin session for an enabled, verified administrator.

Checkout, order history and protected Admin routes still require Clerk. The [authorization integration test](test/authorization.integration.test.ts) switches the guards only inside its test application. It exercises the actual commerce controllers with PostgreSQL and a simulated Stripe gateway. The [session tests](test/sessions.integration.test.ts) also verify that the regular application rejects local cookies on protected order routes.

### Operator commands

Run these from the repository root in a trusted interactive terminal. Enter the email at the prompt. Keep passwords out of shell arguments and history.

| Command                                 | Effect                                                                                                                                                                                              |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm --filter store-api admin:create`  | Create a new administrator. Enter the password twice. Confirm with `CREATE` only after independently verifying email ownership. This records the address as verified and refuses existing accounts. |
| `pnpm --filter store-api admin:promote` | Type `PROMOTE` to grant Admin to an enabled, verified account with a password. Public sign-ups remain ineligible until verification is implemented.                                                 |
| `pnpm --filter store-api admin:demote`  | Type `DEMOTE` to return an administrator to customer access. At least one enabled, verified administrator with a password must remain.                                                              |

Promotion and demotion revoke the account's local sessions in the same transaction. Clerk sessions are unaffected. No HTTP endpoint grants these privileges. Access to the terminal and database credentials controls who can run the commands. Separate operator and application database privileges before deployment.

## Browse the catalog

The public endpoints are `GET /products`, `GET /products/:id`, and `GET /categories`.

With Store API running, start the storefront from a second terminal at the repository root. Configure the storefront with the same Clerk instance as Store API.

```sh
pnpm --filter client dev
```

Open `http://localhost:3000/products` to browse the seeded catalog. The storefront uses `http://127.0.0.1:8004` for the catalog, checkout, and orders by default. Set `NEXT_PUBLIC_STOREFRONT_CATALOG_URL` to use Store API at another address, then restart the storefront.

For checkout, set `STORE_CHECKOUT_RETURN_ORIGIN` in `apps/store-api/.env` to the storefront origin you open in the browser. With the default storefront port, use `http://localhost:3000`. The browser stores carts by origin, and Stripe keeps the return URL saved when the session was created.

If Turbopack cannot start its file watcher, run `WATCHPACK_POLLING=1000 pnpm --filter client exec next dev --webpack --hostname localhost --port 3000`.

Run `pnpm --filter store-api test:catalog` against a freshly seeded local database to verify the catalog routes and their error responses.

## Manage the catalog in Admin

Set `CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` in `apps/store-api/.env` using the same development Clerk instance configured in Admin. The publishable key is named `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` in `apps/admin/.env`. Use the existing account whose signed session has `metadata.role` set to `admin`. `STORE_ADMIN_ORIGIN` defaults to `http://localhost:3001` and must match the origin used to open Admin.

Restart Store API after configuring the keys. Start Admin from a separate terminal at the repository root.

```sh
pnpm --filter admin dev
```

Open `http://localhost:3001/categories` and sign in. Edit the name of **Shoes** while keeping its slug, then refresh the storefront's `/products` page and select the renamed filter. Air Max Sneaker should still appear. Restore the name to **Shoes** after the check.

Admin uses Store API at `http://127.0.0.1:8004` for the dashboard, orders, products, and categories by default. If Store API uses a different address, set `NEXT_PUBLIC_ADMIN_CATALOG_URL` in `apps/admin/.env` and restart Admin.

Open `http://localhost:3001/products` to check the product list. Add a sample product with an existing category, a whole-dollar price, and an image for each color. The form uses the configured Cloudinary uploader. The product should appear in Admin and in its storefront category and detail page.

To verify editing, open a seeded product with **Edit** and change its price. Refresh its storefront detail page to see the update, then restore the original price from Admin.

To verify archiving, click **Archive** on a sample product. After refreshing the storefront, the product is hidden from listings and search, and its detail URL returns a not-found page. Admin keeps the product visible and editable with an **Archived** status. Choose **Restore** to bring it back at the same URL. An archived product still belongs to its category, so move it to another category before deleting that category.

The catalog test command also verifies Admin access using locally signed test sessions, category writes and foreign-key behavior, and product creation, editing, archiving, and restoration in local PostgreSQL.

## Checkout Sessions in Stripe test mode

Apply the checkout migration with `pnpm --filter store-api db:deploy`. The checkout integration test runs as part of `pnpm --filter store-api test:catalog` and uses local PostgreSQL with a simulated Stripe gateway.

The checkout service uses `STORE_STRIPE_TEST_SECRET_KEY` for its Stripe sandbox and `STORE_CHECKOUT_RETURN_ORIGIN` for the storefront return URL. It saves the cart prices, Stripe request, and sandbox account before creating a Session. Each customer and request key identifies one attempt. A retry uses the saved amount and original sandbox. An unresolved attempt older than the safe retry window requires reconciliation.

A restricted sandbox key needs permission to read the account and create and retrieve Checkout Sessions.

## Receive Stripe test webhooks locally

Apply the Store API migrations with `pnpm --filter store-api db:deploy`. Run Stripe CLI in the same sandbox as the Checkout Session key.

```sh
stripe listen --events checkout.session.completed,checkout.session.async_payment_succeeded,refund.created,refund.updated,refund.failed,charge.dispute.created,charge.dispute.updated,charge.dispute.closed \
  --forward-to http://127.0.0.1:8004/webhooks/stripe
```

Set `STRIPE_WEBHOOK_SECRET` in `apps/store-api/.env` to the signing secret printed by Stripe CLI and start or restart Store API. Keep the listener running while you test.

The endpoint verifies the original request bytes and saves the event ID, type, timestamps, and Checkout Session, Refund, or Dispute ID in PostgreSQL. Each event ID gets one inbox row. A successful response confirms receipt.

## Confirm orders from Stripe events

Starting Store API also starts a worker that reads saved `checkout.session.completed` and `checkout.session.async_payment_succeeded` events. It retrieves the current Checkout Session from Stripe and checks the sandbox account, Session, amount, and currency against the saved checkout attempt. A paid Session creates one order from the saved cart snapshot and marks the inbox event processed in the same PostgreSQL transaction.

Temporary failures retry with backoff. Inbox rows in `NEEDS_REVIEW` contain a reason code in `lastError` for events that need investigation. In Admin, open **Orders → Payment Issues** to read up to 25 recent events awaiting retry or review, with their Stripe reference IDs, reason codes, and next retry times. The page reads `GET /admin/payment-issues` using the existing Admin Store API configuration.

The order confirmation integration test uses local PostgreSQL and a simulated Stripe gateway. Run `pnpm --filter store-api test:catalog` after applying migrations, with Store API stopped or against a separate seeded test database so the running worker and the test suite use separate webhook inboxes.

### Link existing orders to their Stripe payments

New order confirmations save the Stripe PaymentIntent ID along with the Checkout Session. If a verified paid Session lacks a PaymentIntent ID, the order remains visible and the event appears in **Payment Issues**.

Apply the additive migration before running the updated API. To preview links for existing Store API orders, run:

```sh
pnpm --filter store-api db:deploy
pnpm --filter store-api backfill:payment-intents
```

The preview uses the configured Stripe sandbox to verify the saved Checkout Session and prints aggregate counts. When the results look right, run `pnpm --filter store-api backfill:payment-intents --apply` to save verified links. Review the reported lookup failures or unmatched records in the Stripe sandbox. Rerunning the command skips orders that already have a link.

## Track Stripe refunds

Issue sandbox refunds in Stripe Dashboard. The worker uses each incoming refund event to retrieve the current refund from Stripe and match its PaymentIntent to a confirmed order. A restricted sandbox key needs read access to Refunds. For existing orders, link their PaymentIntents before testing refunds. Tracking starts with incoming events.

The worker saves one row per Stripe Refund ID. The storefront order history and Admin orders show the sum of successful refunds alongside the original order total. An unmatched refund retries while the order link may still be pending and then appears in **Payment Issues**.

## Track Stripe disputes

Store API reads the current status of each dispute from Stripe and links it to a confirmed order through the saved PaymentIntent. It saves the dispute and marks the webhook processed in the same PostgreSQL transaction. A restricted sandbox key needs read access to Disputes. Dispute responses and evidence stay in Stripe Dashboard.

Admin orders show the Stripe status. Customers see whether payment review is open or resolved. When an order has several disputes, the order pages show the newest open case first, or the latest resolved case when all are closed. A dispute has its own status alongside the payment and refund status. Disputes without a confirmed order link appear in **Payment Issues** after the worker retries.

A signed resend can fill in the Dispute ID for an event saved before dispute tracking was added. Other repeat deliveries leave the existing inbox row as recorded.

## Test checkout and orders in the browser

1. Apply all Store API migrations and run the API with the Stripe CLI listener above. Use `STORE_CHECKOUT_RETURN_ORIGIN=http://localhost:3000` when opening the storefront on that origin.
2. Set `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` to the `pk_test_` key for the same Stripe sandbox as Store API. Start or restart the storefront with `pnpm --filter client dev`.
3. Sign in, add a seeded product to the cart, and place a sandbox order with Stripe's test card. The return page waits for the PostgreSQL order, then offers a link to `/orders`.
4. Open `http://localhost:3001/orders` as an administrator and match the order ID and amount with the storefront. Admin reads confirmed orders from `NEXT_PUBLIC_ADMIN_CATALOG_URL` or the local Store API at `http://127.0.0.1:8004`.
5. Issue a partial refund for that payment in Stripe Dashboard, wait for the webhook worker, then reload both order pages and compare the refunded amount. Issue the remaining refund to check the fully refunded order.
6. Place a separate order with Stripe's asynchronous dispute test card `4061 2199 4639 3810`. Refresh the two order pages once the dispute appears in Stripe Dashboard. In the sandbox Dashboard, use `winning_evidence` or `losing_evidence` in the **Additional information** field and submit it to simulate closure. Refresh both pages and compare the outcome. [Stripe dispute testing instructions](https://docs.stripe.com/testing#disputes)

Admin user management uses the Clerk-backed auth service.

The Admin home page also reads from Store API. Its `GET /admin/dashboard` endpoint requires an Admin session and returns the last eight UTC months of confirmed order counts, the five most recent confirmed orders, and up to five recent active products.
