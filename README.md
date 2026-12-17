# ECOM-RR

A full-stack e-commerce platform with a customer storefront and an Admin dashboard. Store API manages customer and administrator accounts, sessions, the catalog, checkout and orders in PostgreSQL. The legacy Clerk user management pages are unavailable during migration.

| Workspace      | Local address           | Responsibilities                                                 |
| -------------- | ----------------------- | ---------------------------------------------------------------- |
| `client`       | `http://localhost:3000` | Storefront, cart, checkout, and customer orders                  |
| `admin`        | `http://localhost:3001` | Dashboard, catalog, orders, payment issues, and account settings |
| `store-api`    | `http://localhost:8004` | NestJS API, Stripe webhooks, and PostgreSQL order confirmation   |
| `auth-service` | `http://localhost:8003` | Legacy Clerk user management                                     |

## Local development

Use Node.js 24.7 or later in the 24.x series, pnpm 12.16.1, and Docker Compose.

1. Install workspace dependencies.

   ```bash
   pnpm install
   ```

2. Set `REFACTOR_POSTGRES_PASSWORD` in `infra/refactor/.env`. From `infra/refactor`, start PostgreSQL.

   ```bash
   docker compose up -d --wait
   ```

3. Configure each app using the examples below and the [Store API environment template](apps/store-api/.env.example). The storefront and Admin use separate Store API sessions. Only the legacy auth service still needs Clerk credentials. Point `STORE_DATABASE_URL` at the refactor PostgreSQL database on port `55432`.

4. From the repository root, apply the migrations and start the apps. The development seed adds sample products to an empty catalog.

   ```bash
   pnpm --filter store-api db:deploy
   pnpm --filter store-api db:seed
   pnpm dev
   ```

To run a single app, use `pnpm --filter <workspace> dev`. For a sandbox checkout, follow the [Stripe CLI webhook setup](apps/store-api/README.md#receive-stripe-test-webhooks-locally).

## Environment variables

Set `STORE_CHECKOUT_RETURN_ORIGIN=http://localhost:3000` in `apps/store-api/.env` when using the default storefront address. The [Store API setup](apps/store-api/README.md) covers database initialization, local sessions, and checkout.

### `apps/client/.env`

Use `localhost` for both browser-facing URLs to keep the session cookie available. Register at [Create an account](http://localhost:3000/account/sign-up) and save the one-time recovery code. Existing Clerk orders retain their previous owner IDs until accounts are migrated.

```env
NEXT_PUBLIC_STOREFRONT_CATALOG_URL=http://localhost:8004
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=
```

### `apps/admin/.env`

Use `localhost` for Admin and Store API. If you need a local administrator, run `pnpm --filter store-api admin:create` in a trusted terminal after applying migrations. [Sign in to Admin](http://localhost:3001/sign-in) with that username and password. The [operator commands](apps/store-api/README.md#operator-commands) manage permissions and password resets.

The migrated Admin pages use the catalog URL and Cloudinary settings. The remaining Clerk and auth service entries below belong to the legacy user management code.

```env
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=
CLERK_SECRET_KEY=
NEXT_PUBLIC_CLERK_SIGN_IN_URL=/sign-in
NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL=/
NEXT_PUBLIC_ADMIN_CATALOG_URL=http://localhost:8004
NEXT_PUBLIC_AUTH_SERVICE_URL=http://localhost:8003
NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME=
```

### `apps/auth-service/.env`

```env
CLERK_PUBLISHABLE_KEY=
CLERK_SECRET_KEY=
```

## Checks

```bash
pnpm build
pnpm check-types
pnpm --filter auth-service test
pnpm --filter store-api test:catalog
```

Run the Store API integration tests against a freshly seeded local PostgreSQL database. Use a separate database when Store API is already running.

## Legacy data and payment history

The former product, payment, and order databases are retained as an archive. The storefront and Admin display Store API orders with [refund status](apps/store-api/README.md#track-stripe-refunds) and [dispute status](apps/store-api/README.md#track-stripe-disputes). During the sandbox phase, issue refunds and respond to disputes in Stripe Dashboard. The [legacy migration guide](migration.md) records the former services and their payment tracking as of `ba7db43`.

For project notes in Chinese, see [项目总览与迭代规划](./docs/项目总览与迭代规划.md). Interview notes are under [docs/interview-preparation](./docs/interview-preparation/README.md).
