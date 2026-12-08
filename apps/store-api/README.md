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
WATCHPACK_POLLING=1000 NEXT_PUBLIC_PRODUCT_SERVICE_URL=http://127.0.0.1:8004 \
  pnpm --filter client exec next dev --webpack --hostname localhost --port 3002
```

Open `http://localhost:3002/products` in a browser to browse the seeded catalog. The storefront still uses its existing Clerk development configuration. The catalog URL override applies to that storefront process.

Run `pnpm --filter store-api test:catalog` against a freshly seeded local database to verify the three endpoints and their error responses.
