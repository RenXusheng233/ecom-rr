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

## Browse the catalog

The public endpoints are `GET /products`, `GET /products/:id`, and `GET /categories`.

With the Store API running, start a local storefront preview from a second terminal at the repository root.

```sh
WATCHPACK_POLLING=1000 NEXT_PUBLIC_STOREFRONT_CATALOG_URL=http://127.0.0.1:8004 \
  pnpm --filter client exec next dev --webpack --hostname localhost --port 3002
```

Open `http://localhost:3002/products` in a browser to browse the seeded catalog. `NEXT_PUBLIC_STOREFRONT_CATALOG_URL` selects the Store API and makes that storefront instance browse-only. Checkout displays an unavailable message, and account pages lead back to the catalog. The preview skips Clerk session handling so Admin can use its own Clerk session in the same browser profile.

Restart a running preview to use the new setting. The previous local `NEXT_PUBLIC_PRODUCT_SERVICE_URL=http://127.0.0.1:8004` command also activates browse-only mode.

Run `pnpm --filter store-api test:catalog` against a freshly seeded local database to verify the catalog routes and their error responses.

## Manage the catalog in Admin

Set `CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` in `apps/store-api/.env` using the same development Clerk instance configured in Admin. The publishable key is named `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` in `apps/admin/.env`. Use the existing account whose signed session has `metadata.role` set to `admin`. `STORE_ADMIN_ORIGIN` defaults to `http://localhost:3001` and must match the origin used to open Admin.

Restart Store API after configuring the keys. Start the Admin preview from a separate terminal at the repository root.

```sh
WATCHPACK_POLLING=1000 NEXT_PUBLIC_ADMIN_CATALOG_URL=http://127.0.0.1:8004 \
  pnpm --filter admin exec next dev --webpack --hostname localhost --port 3001
```

Open `http://localhost:3001/categories` and sign in. Edit the name of **Shoes** while keeping its slug, then refresh `http://localhost:3002/products` and select the renamed filter. Air Max Sneaker should still appear. Restore the name to **Shoes** after the check.

The override connects Admin's category management, product list, and product forms to Store API. The default Admin configuration uses the legacy product service and its Stripe archive tools.

Open `http://localhost:3001/products` to check the product list. Add a sample product with an existing category, a whole-dollar price, and an image for each color. The form uses the configured Cloudinary uploader. The product should appear in Admin and in its storefront category and detail page.

To verify editing, open a seeded product with **Edit** and change its price. Refresh its storefront detail page to see the update, then restore the original price from Admin.

To verify archiving, click **Archive** on a sample product. After refreshing the storefront, the product is hidden from listings and search, and its detail URL returns a not-found page. Admin keeps the product visible and editable with an **Archived** status. Choose **Restore** to bring it back at the same URL. An archived product still belongs to its category, so move it to another category before deleting that category.

The catalog test command also verifies Admin access using locally signed test sessions, category writes and foreign-key behavior, and product creation, editing, archiving, and restoration in local PostgreSQL.

## Checkout Sessions in Stripe test mode

Apply the checkout migration with `pnpm --filter store-api db:deploy`. The checkout integration test runs as part of `pnpm --filter store-api test:catalog` and uses local PostgreSQL with a simulated Stripe gateway.

The internal checkout service uses `STORE_STRIPE_TEST_SECRET_KEY` for its Stripe sandbox and `STORE_CHECKOUT_RETURN_ORIGIN` for the storefront return URL. It saves the cart prices, Stripe request, and sandbox account before creating a Session. Each customer and request key identifies one attempt. A retry uses the saved amount and original sandbox. An unresolved attempt older than the safe retry window requires reconciliation. The storefront enables checkout when the payment-to-order flow is ready.

A restricted sandbox key needs permission to read the account and create and retrieve Checkout Sessions.

## Receive Stripe test webhooks locally

Apply the inbox migration with `pnpm --filter store-api db:deploy`. Run Stripe CLI in the same sandbox as the Checkout Session key.

```sh
stripe listen --events checkout.session.completed,checkout.session.async_payment_succeeded \
  --forward-to http://127.0.0.1:8004/webhooks/stripe
```

Set `STRIPE_WEBHOOK_SECRET` in `apps/store-api/.env` to the signing secret printed by Stripe CLI and start or restart Store API. Keep the listener running while you test.

The endpoint verifies the original request bytes and saves the event ID, type, timestamps, and Checkout Session ID in PostgreSQL. Each event ID gets one inbox row. A successful response confirms receipt. The order confirmation step will process the saved events.
