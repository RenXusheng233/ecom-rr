# ECOM-RR

ECOM-RR is a personal e-commerce demo with a storefront and an Admin dashboard backed by one NestJS API and one PostgreSQL database. Store API owns accounts, sessions, catalog pricing, checkout and orders.

## Try the demo

[Browse the storefront](https://ecom-rr-storefront.vercel.app/products) or [sign in to Admin](https://ecom-rr-admin.vercel.app/sign-in) with an administrator account.

**Stripe is in test mode. No real charges or shipments are made.** You can try the complete checkout flow and view a saved demo order.

1. Add a product to your cart. Sign in or create a customer account and save the recovery code.
2. Enter fictional contact and shipping details. Never enter real card information.
3. Select Card and use [Stripe’s test Visa](https://docs.stripe.com/testing) `4242 4242 4242 4242`, any future expiry date and any three-digit CVC.
4. Choose **Simulate payment** and wait for **Demo order confirmed**. Check [Your Orders](https://ecom-rr-storefront.vercel.app/orders) for the result.

| Workspace   | Local URL                                      | Guide                                                                   |
| ----------- | ---------------------------------------------- | ----------------------------------------------------------------------- |
| `client`    | [Storefront](http://localhost:3000)            | [Customer accounts, cart and checkout](apps/client/README.md)           |
| `admin`     | [Admin](http://localhost:3001)                 | [Administrator access, catalog and orders](apps/admin/README.md)        |
| `store-api` | [Products API](http://localhost:8004/products) | [Database, authentication and payment events](apps/store-api/README.md) |

## Local development

Use Node.js 24.7 or later in the 24.x series, pnpm 12.16.1, and Docker Compose. Run the commands below from the repository root.

1. Install the workspace dependencies.

   ```bash
   pnpm install
   ```

2. Create `infra/refactor/.env` and set `REFACTOR_POSTGRES_PASSWORD` to a local password. Start [PostgreSQL 18.4](infra/refactor/compose.yml) on port `55432`.

   ```bash
   docker compose -f infra/refactor/compose.yml up -d --wait
   ```

3. Configure the three apps using the [environment variables](#environment-variables) below. You can browse the catalog and test accounts without Stripe or Cloudinary.

4. Apply migrations and seed the development catalog. On an empty database the seed creates two categories and three products. If upgrading an existing database, read the [upgrade notes](apps/store-api/README.md#upgrading-existing-store-api-accounts) first.

   ```bash
   pnpm --filter store-api db:deploy
   pnpm --filter store-api db:seed
   ```

5. To use Admin, create an administrator in a trusted terminal. Choose a unique username, enter the password twice and type `CREATE`. Skip this step if you already have an administrator.

   ```bash
   pnpm --filter store-api admin:create
   ```

6. Start all three apps.

   ```bash
   pnpm dev
   ```

Open the [catalog](http://localhost:3000/products) to check the sample products. [Create a customer account](http://localhost:3000/account/sign-up) and save the recovery code when it appears. [Sign in to Admin](http://localhost:3001/sign-in) separately with the administrator account.

To run a single workspace, use `pnpm --filter client dev`, `pnpm --filter admin dev` or `pnpm --filter store-api dev`.

## Environment variables

Keep local `.env` files out of Git. Use `localhost` consistently in browser URLs and the app settings below. Restart the affected app after editing its environment.

### Store API

Create `apps/store-api/.env` from the [environment template](apps/store-api/.env.example). Replace the password placeholder in `STORE_DATABASE_URL` with the password from step 2. Keep the database host port at `55432`.

The default API port is `8004`. Set `STORE_ADMIN_ORIGIN=http://localhost:3001` and `STORE_CHECKOUT_RETURN_ORIGIN=http://localhost:3000` to match the two frontends.

For new product images, follow the [signed Cloudinary setup](apps/store-api/README.md#signed-cloudinary-uploads). The four Cloudinary settings belong in Store API. Browsing the catalog and editing existing product text or prices work without them.

### Storefront

Create `apps/client/.env`.

```env
NEXT_PUBLIC_STOREFRONT_CATALOG_URL=http://localhost:8004
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=
```

For checkout, set the storefront publishable key and Store API's `STORE_STRIPE_TEST_SECRET_KEY` from the same Stripe sandbox. Follow the [Stripe CLI setup](apps/store-api/README.md#receive-stripe-test-webhooks-locally) to set `STRIPE_WEBHOOK_SECRET` and forward payment events during testing.

### Admin

Create `apps/admin/.env`.

```env
NEXT_PUBLIC_ADMIN_CATALOG_URL=http://localhost:8004
```

Admin gets signed upload instructions from Store API. Seeded product images are local development examples.

## Hosted database

Follow the [Neon setup](apps/store-api/README.md#neon-setup) before deploying Store API. Use a dedicated database for the hosted demo, apply the committed migrations and create a separate administrator. Only Store API needs the pooled database URL. Keep the Docker settings and sample data local.

To reuse products you created locally, follow the [catalog transfer guide](apps/store-api/README.md#copy-the-local-catalog-to-neon). It copies active products and their categories to Neon using existing Cloudinary images. You can preview the changes before writing anything.

## Vercel authentication

Local development still connects directly to Store API. On Vercel, each frontend forwards browser requests through its own `/api/store` routes so its session cookie stays on that site's hostname. Store API verifies the site, session and role. Server-rendered catalog pages still read directly from Store API.

Use three projects with access to workspace files outside their app directories. Enable [system environment variables](https://vercel.com/docs/environment-variables/system-environment-variables) in all three. Vercel supplies `VERCEL` and the Next.js build sets `NEXT_PUBLIC_STORE_API_PROXY` automatically. Leave both out of local `.env` files.

Choose one stable HTTPS address per project and environment. Use exact origins without a path or trailing slash. Sign in through those addresses, since a different preview hostname will fail the origin check.

| Vercel project | URL settings                                                                                     | Server-only secrets             |
| -------------- | ------------------------------------------------------------------------------------------------ | ------------------------------- |
| Storefront     | `NEXT_PUBLIC_STOREFRONT_CATALOG_URL` points to Store API                                         | `STORE_STOREFRONT_PROXY_SECRET` |
| Admin          | `NEXT_PUBLIC_ADMIN_CATALOG_URL` points to Store API                                              | `STORE_ADMIN_PROXY_SECRET`      |
| Store API      | `STORE_CHECKOUT_RETURN_ORIGIN` points to the storefront and `STORE_ADMIN_ORIGIN` points to Admin | Both secrets above              |

Generate two independent random 32-byte values as 64 lowercase hexadecimal characters each. Copy each value to its matching frontend and Store API. Use separate values for Preview and Production. Keep them out of `NEXT_PUBLIC_*`, Git and logs. Redeploy affected projects after changing settings. See [Store API build and runtime](apps/store-api/README.md#vercel-build-and-runtime) for the database and build settings. Before enabling sandbox checkout, configure and verify [Stripe processing on Vercel](apps/store-api/README.md#stripe-processing-on-vercel), including the endpoint signing secret and `CRON_SECRET`.

To verify a deployment, sign in to both sites, refresh each page and sign out of one site. The other session should stay active. A customer must be denied access to Admin. Check that the browser calls its own site's `/api/store` paths and that each site's cookie is Secure and HttpOnly.

The proxy uses [Vercel's visitor IP header](https://vercel.com/docs/headers/request-headers#x-vercel-forwarded-for) for authentication rate limits. Store API instances share [authentication limits](apps/store-api/README.md#registration-and-login-limits) through PostgreSQL. Before deploying this update to an existing Neon database, [migrate and grant the runtime role access](apps/store-api/README.md#upgrade-an-existing-database-for-shared-limits).

## Checks

```bash
pnpm build
pnpm check-types
pnpm lint
pnpm test:unit
```

Build first so the shared schemas are available to the storefront, Admin and shared package tests.

The [Store API integration suite](apps/store-api/README.md#integration-tests) writes test data. Run it against a separate, freshly seeded local database.

The [CI workflow](.github/workflows/ci.yml) runs these checks on pull requests targeting `dev` or `main` and on pushes to either branch. The `validate` job runs the Store API integration suite, then installs headless Chromium and runs all three browser profiles. Each suite uses its own disposable PostgreSQL 18.4 container. CI needs no project secrets and performs no deployment.

To reproduce the browser check locally, follow the setup below and run `pnpm test:e2e --forbid-only --workers=1`. CI uses one worker to limit resource contention and fails if a focused test such as `test.only` would skip the rest of the suite.

### Local browser tests

After `pnpm install`, start Docker and run these commands from the repository root in Bash.

```bash
pnpm exec playwright install --only-shell chromium  # once per browser version
pnpm test:e2e
```

Playwright runs the storefront tests in desktop Chromium and an emulated Pixel 5.

- The [account test](e2e/storefront/auth.spec.ts) registers a customer, saves the recovery code and signs in to view Orders. It checks that the session survives a refresh and that signing out blocks access to Orders and Cart. After a password reset, it verifies that the old code and password no longer work.
- The [cart tests](e2e/storefront/cart.spec.ts) cover the first add notification, saved variants, subtotals, removal, empty carts and guest carts across sign-in. They simulate an older price in browser storage and verify that customers must accept the current price. Valid shipping details reach the payment screen with external requests and checkout session creation blocked.
- The [Buy Now tests](e2e/storefront/buy-now.spec.ts) check that only the selected product, size, color and quantity reach checkout after sign-in. They verify that the saved cart stays separate even for an identical item, that the catalog determines the price and that invalid selections cannot reach shipping. They use the same payment blocking as the cart tests.
- The [payment tests](e2e/storefront/payment.spec.ts) verify that refreshing the page or retrying after a lost response reuses the same request key, checkout attempt and Stripe session. After closing the tab, the customer must choose **Resume checkout** to continue the previous purchase. Shipping details must be re-entered after a reload or a new tab.
- The same tests check that an open payment form rechecks the session before confirmation. A processing payment allows a status check. An expired checkout or a failed payment allows a separate purchase only after an explicit choice. Buy Now and cart checkouts for identical items keep their own sessions.
- The [order confirmation tests](e2e/storefront/confirmation.spec.ts) wait for the storefront to show a pending order before sending a [locally signed checkout event](apps/store-api/test/e2e-webhook.ts). Store API verifies the signature and its worker creates the order in the temporary database. The tests check the paid receipt after a refresh and verify that only the matching cart clears. Failed payments, Buy Now purchases and delayed confirmations for changed carts leave the saved items intact.

Each payment suite signs in once per browser profile with separate desktop and mobile customers. Each test starts with fresh browser storage and a distinct cart or variant. Playwright simulates [Stripe.js](e2e/storefront/local-stripe.ts) and controls the [Stripe checkout gateway](apps/store-api/test/start-e2e.ts) through the temporary run directory. The runner generates a disposable webhook signing key. No Stripe CLI, external payment requests or real charges are involved.

Admin tests run on desktop only.

- The [access tests](e2e/admin/auth.spec.ts) verify that an active storefront session and valid customer credentials cannot grant Admin access. An administrator can view the dashboard and Users page, refresh and sign out without ending the storefront session.
- The [catalog tests](e2e/admin/catalog.spec.ts) create, rename and delete an empty category. They also publish and edit a product, then check its price and availability in a separate shopper session. Archiving the last product hides its category from shoppers while keeping it protected from deletion in Admin. Restoring the product makes the original link work again.
- A [local Cloudinary simulation](e2e/admin/local-cloudinary.ts) rejects the first upload and signs the retry with a disposable key. Store API verifies the receipt and uses a bundled image so no files are sent to Cloudinary.

To run a single flow, pass its file name, for example `pnpm test:e2e storefront/payment.spec.ts`. To run one profile, use `pnpm test:e2e --project=admin-desktop`, `--project=storefront-mobile` or `--project=storefront-desktop`.

The runner builds all three apps in a temporary directory and migrates and seeds a disposable PostgreSQL 18.4 container. It creates test accounts with fresh passwords for each run. Keep ports `13000` (storefront), `13001` (Admin) and `18004` (Store API) free. No development database, app `.env` files, Stripe keys or Cloudinary credentials are required. The temporary apps and container are cleaned up on exit.

## Release workflow

1. Open a feature PR into `dev` and review the **CI / validate** result before merging.
2. Open a release PR from `dev` into `main`. The GitHub ruleset requires the `validate` check from GitHub Actions on `main`. Use **Create a merge commit** to preserve shared history.
3. Vercel tracks `main` for all three projects. Preview deployments are disabled. Check the deployment status for each affected app, then verify sign-in and [demo checkout](#try-the-demo) on the permanent URLs.

The [Store API catalog](https://ecom-rr-store-api.vercel.app/categories) is public. Vercel’s Production environment hosts the demo with Stripe test keys. Apply any required [database migrations](apps/store-api/README.md#neon-setup) separately before releasing code that depends on them.

## Project documentation

- [Roadmap and completed work](TODO.md)
- [Account management and operator commands](apps/store-api/README.md#operator-commands)
- [Sandbox checkout and order verification](apps/store-api/README.md#test-checkout-and-orders-in-the-browser)
- [Legacy migration guide in Chinese](migration.md) — historical reference for the former services at `ba7db43`. The old product, payment and order databases are retained as archives.
