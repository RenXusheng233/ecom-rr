# ECOM-RR

ECOM-RR is a storefront and an Admin dashboard backed by one NestJS API and one PostgreSQL database. Store API owns accounts, sessions, catalog pricing, checkout and orders. Payments run in Stripe test mode.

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

## Checks

```bash
pnpm build
pnpm check-types
pnpm lint
```

The [Store API integration suite](apps/store-api/README.md#integration-tests) writes test data. Run it against a separate, freshly seeded local database.

## Project documentation

- [Roadmap and completed work](TODO.md)
- [Account management and operator commands](apps/store-api/README.md#operator-commands)
- [Sandbox checkout and order verification](apps/store-api/README.md#test-checkout-and-orders-in-the-browser)
- [Legacy migration guide in Chinese](migration.md) — historical reference for the former services at `ba7db43`. The old product, payment and order databases are retained as archives.
