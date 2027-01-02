# Store API

Store API is the NestJS backend for the [storefront](../client/README.md) and [Admin](../admin/README.md). It manages accounts, sessions, products, checkout, orders and Stripe events in one PostgreSQL [schema](prisma/schema.prisma).

## Run locally

Follow the [local setup](../../README.md#local-development) to install dependencies, start PostgreSQL and create `apps/store-api/.env` from the [environment template](.env.example). If you already ran `pnpm dev` at the repository root, Store API is running.

For a new development database, run these commands from the repository root to apply all migrations, seed the catalog and start only Store API. See the [upgrade notes](#upgrading-existing-store-api-accounts) before migrating an existing database.

```sh
pnpm --filter store-api db:deploy
pnpm --filter store-api db:seed
pnpm --filter store-api dev
```

The server listens on `127.0.0.1:8004` by default. Check [products](http://localhost:8004/products) and [categories](http://localhost:8004/categories). The [seed](prisma/seed.ts) creates two categories and three products on an empty database. It skips products with the same name and category.

## Shared schemas and server builds

Run `pnpm --filter store-api build` from the repository root. This compiles the shared validation schemas, generates Prisma Client and builds NestJS. Store API loads CommonJS from `packages/types/dist`. The storefront and Admin still import the TypeScript sources. The development server and operator commands build the schemas automatically on startup. Restart Store API after editing shared schemas.

For a standalone Node server, keep the built `@repo/types` workspace package (including `dist/package.json`) and its dependencies alongside Store API. Run `pnpm --filter store-api start` after building. To check both function entry points without a database, run the following after the build.

```sh
pnpm --filter store-api exec tsx --test test/function-startup.integration.test.ts
```

## Vercel build and runtime

Use `apps/store-api` as the project root and enable [source files outside the root](https://vercel.com/docs/monorepos/monorepo-faq) for workspace packages. Keep [system environment variables](https://vercel.com/docs/environment-variables/system-environment-variables) enabled. Set `ENABLE_EXPERIMENTAL_COREPACK=1` in Vercel's build environment so [Corepack](https://vercel.com/docs/package-managers) uses the pnpm version pinned in the repository root. No local environment changes are needed.

Select **Other** as the framework preset, use Node 24 and leave the output directory unset. [vercel.json](vercel.json) runs the Store API build and packages the compiled `@repo/types` schemas with both functions. [Store API](src/vercel/store.ts) handles HTTP requests and [the private queue consumer](src/vercel/stripe-events.ts) handles Stripe events. The build requires no database connection and runs no migrations.

### First deployment check

[vercel.json](vercel.json) selects [Singapore (`sin1`)](https://vercel.com/docs/regions) for both functions, close to the Neon database in AWS `ap-southeast-1`. Confirm the region in Vercel after deployment.

The hosted demo follows the [Git release workflow](../../README.md#release-workflow). For a new project, configure the Production environment before the first deployment. [Vercel treats the first CLI deployment as Production](https://vercel.com/docs/cli/deploy#prod) even from a feature branch. Review deployment protection before uploading. The `--prod --skip-domain` flags defer domain assignment, but the deployment URL still needs access controls.

1. Set `ENABLE_EXPERIMENTAL_COREPACK=1` for the build. Set `STORE_DATABASE_URL` to the migrated demo database's pooled `store_runtime` URL and configure `CRON_SECRET` for [scheduled recovery](#stripe-processing-on-vercel). [Production schedules start active](https://vercel.com/docs/schedules/concepts). Check the schedule status after deploying.
2. Request `GET /categories` and `GET /products`. On an empty database, both should return HTTP 200 and `[]`. These checks need no Stripe or Cloudinary credentials.
3. Configure [frontend origins and proxy secrets](../../README.md#vercel-authentication) before testing sign-in. Verify the queue and recovery schedule before enabling sandbox checkout.

### Neon setup

For a new hosted demo, start with an empty database on [Neon Free](https://neon.com/docs/introduction/plans). Choose PostgreSQL 18 in a region close to the Store API functions. Keep local accounts, sessions, test orders and example products out of this database. If you enable Preview deployments later, use separate credentials and a separate database for them.

The same `STORE_DATABASE_URL` setting has three separate uses. [Neon recommends a direct connection for migrations and a pooled connection for the app](https://neon.com/docs/guides/prisma). Preserve the TLS settings supplied by Neon.

| Where                       | Connection                                                     | Purpose                            |
| --------------------------- | -------------------------------------------------------------- | ---------------------------------- |
| Local `apps/store-api/.env` | Docker on port 55432                                           | Development                        |
| Temporary operator terminal | Direct Neon owner URL with pooling off                         | Migrations and administrator setup |
| Vercel Store API project    | Pooled Neon `store_runtime` URL with `-pooler` in the hostname | HTTP and queue functions           |

**Prepare the database.** In Neon, open **Connect**, select the project, branch, database and owner role for the target environment, then turn connection pooling off. A dedicated Preview project may use Neon's default branch named `production`. Open a fresh zsh terminal at the repository root. The following prompt hides the URL and keeps it out of shell history. Paste the direct URL only at that prompt.

```zsh
unset STORE_DATABASE_URL
read -rs 'STORE_DATABASE_URL?Direct Neon URL: '
echo
export STORE_DATABASE_URL
pnpm --filter store-api db:status
```

Check the reported host and database against Neon before continuing. Stop if the target is wrong, the connection fails or Prisma reports a failed or divergent migration. On a new database, status exits with an error for pending migrations. In that case, run the following commands in the same terminal.

```sh
pnpm --filter store-api db:deploy
pnpm --filter store-api db:status
```

Once the schema is up to date, create the first administrator using the [interactive operator command](#operator-commands). Skip creation if the account already exists. Close this terminal when finished. Never run the local seed, development server or test suite in this session.

```sh
pnpm --filter store-api db:generate
pnpm --filter store-api admin:create
unset STORE_DATABASE_URL
```

#### Upgrade an existing database for shared limits

The [shared limits migration](prisma/migrations/20270101000100_shared_auth_limits/migration.sql) adds two empty tables. Existing accounts, sessions and orders stay unchanged. No new environment variables are needed.

1. For local development, confirm the database target with `pnpm --filter store-api db:status`, apply pending migrations with `pnpm --filter store-api db:deploy`, then run `pnpm --filter store-api db:generate` and restart Store API. An owner connection already has access. Skip seeding an existing catalog.
2. Before merging a release to `main`, use the [direct Neon owner connection](#neon-setup) to check the target, apply the migration and verify status. In the same database, run the following grant as the owner for the existing role. Keep the existing password and pooled application URL.

   ```sql
   GRANT SELECT, INSERT, UPDATE, DELETE ON
     public."AuthRateLimit", public."RegistrationAttempt" TO store_runtime;
   ```

3. Verify that the following query returns no missing privileges before deploying.

   ```sql
   SELECT relation, permission
   FROM (VALUES ('public."AuthRateLimit"'), ('public."RegistrationAttempt"')) AS tables(relation)
   CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) AS permissions(permission)
   WHERE NOT has_table_privilege('store_runtime', relation, permission);
   ```

4. After deployment, verify storefront and Admin sign-in. Only upgraded instances share the limits. To roll back, redeploy the previous API and leave the additive tables in place. The previous version resumes per-process limits.

#### Set up the runtime role

Follow these steps once per fresh Neon branch. Skip them if `store_runtime` already connects successfully. Repeating password initialization will interrupt access. Leave the database owner's password unchanged.

1. In the Neon SQL Editor, verify the same branch, database and owner. Run [store-runtime.sql](../../infra/neon/store-runtime.sql) once to create `store_runtime` and grant access. If the role is missing from the Console, check it in SQL before trying to create it again.

   ```sql
   SELECT rolname, rolcanlogin, rolcreatedb, rolcreaterole
   FROM pg_roles WHERE rolname = 'store_runtime';
   ```

   One row means the role exists. If there is no row, check the branch and the script result before continuing.

2. The script creates the role without a password. [Neon requires an initial password before a reset](https://neon.com/docs/manage/roles#set-a-first-password-on-a-role-created-with-sql). For the newly created role, run this block as the owner. It disables login and generates a temporary password inside PostgreSQL so you never paste a password into the editor.

   ```sql
   DO $$
   BEGIN
     EXECUTE format(
       'ALTER ROLE store_runtime NOLOGIN PASSWORD %L',
       gen_random_uuid()::text || gen_random_uuid()::text
     );
   END
   $$;
   ```

3. Refresh **Postgres database → Roles**. Open the menu for **store_runtime** and select **Reset password → Reset**. [Neon generates the final password](https://neon.com/docs/manage/roles#create-a-restricted-role-without-exposing-its-password) and preserves the grants. If the role is missing or the reset fails, leave login disabled and check the branch and SQL results.

4. Only after the reset succeeds, return to the SQL Editor and run this statement separately.

   ```sql
   ALTER ROLE store_runtime LOGIN;
   ```

**Connect the application.** Open **Connect** again, choose `store_runtime` and turn pooling on. Save the full pooled URL as `STORE_DATABASE_URL` only in the Store API project's matching Vercel environment. Keep the local Docker URL unchanged. Deploy or redeploy Store API.

Treat the runtime URL as sensitive. The login cannot run migrations or promote an existing account. Prisma supplies the initial role on insert, so anyone with the credential can still create accounts with elevated privileges. Review grants when adding tables or changing writes.

**Verify the hosted demo.** On an empty database, check the two catalog endpoints above for empty arrays. Sign in to Admin and register a storefront customer. Confirm that the customer cannot sign in to Admin. Add a product with a Cloudinary image and verify it in the storefront. If setup fails, pause the rollout and keep the previous deployment pointed at its original database. Check migration status before retrying. Never reset a database that contains data you want to keep.

**Watch usage.** Each warm Vercel function instance has a pool of up to five connections with a ten-second connection wait and a five-second idle timeout. The 15-minute recovery check can wake Neon even with no visitors. If each of 2,976 runs in a 31-day month keeps a 0.25 CU compute active for five minutes, that alone uses about 62 CU-hours of the [100 CU-hours per project on Neon Free](https://neon.com/docs/introduction/plans). Actual usage depends on timing, load and autoscaling. Keep Preview schedules inactive outside testing. Review compute usage after the first day and check both providers' [plan](https://neon.com/docs/introduction/plans) and [schedule limits](https://vercel.com/docs/schedules/limits) monthly.

### Stripe processing on Vercel

1. In the Store API project, set `CRON_SECRET` to a separate random value per environment (use 32 random bytes encoded as hex). Vercel sends it in the [scheduled request](https://vercel.com/docs/schedules/handle-runs). Missing or short secrets (under 16 characters) disable recovery.
2. Use the same Stripe sandbox for `STORE_STRIPE_TEST_SECRET_KEY` in Store API and `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` in the storefront. Set `STORE_CHECKOUT_RETURN_ORIGIN` to the storefront's HTTPS origin.
3. Register a [Stripe sandbox webhook](https://docs.stripe.com/webhooks) for the Store API's HTTPS URL ending in `/webhooks/stripe`. Subscribe to the eight event types in the [local listener command](#receive-stripe-test-webhooks-locally). Use this endpoint's signing secret for `STRIPE_WEBHOOK_SECRET` in Vercel. Keep the Stripe CLI secret local. Redeploy after setting the values. Check that deployment protection allows Stripe to reach this path.
4. Before opening checkout to others, confirm the `stripe-events` consumer and `recover-stripe` schedule appear in Vercel. Run the schedule once and check for HTTP 200. Complete a sandbox checkout, check the event in Stripe and the order in Admin, then resend the same event and verify there is still one order. Repeat the [refund and dispute checks](#test-checkout-and-orders-in-the-browser) using the deployed sites.

**Delivery.** Store API verifies the signature and records the event in PostgreSQL before publishing just its ID to [Vercel Queues](https://vercel.com/docs/queues/concepts). A failed publish returns HTTP 503 so Stripe can retry. Duplicate deliveries are safe to process. The consumer runs up to three deliveries concurrently, respects the saved retry time and stops after 16 deliveries per message. PostgreSQL retains pending work beyond the queue's default 24-hour retention.

**Recovery.** Every 15 minutes, [Vercel Schedules](https://vercel.com/docs/schedules) calls `POST /internal/stripe/recover` to process up to three supported events at least one minute overdue, even during a queue outage. [Preview schedules start inactive](https://vercel.com/docs/schedules/concepts). Enable one temporarily for testing. On Hobby, one continuously active schedule uses 2,976 of the team's [5,000 runs](https://vercel.com/docs/schedules/limits) over 31 days. Start times can vary by up to 15 minutes. Monitor failed runs and overdue inbox rows. A growing backlog can take multiple runs to clear.

**Rollback.** Pause new checkouts before reverting the deployment. Check the previous deployment's queue because messages remain pinned to the deployment that published them. If hosted processing is unavailable, use the standalone worker with the same database and Stripe sandbox to drain pending work. Check Payment Issues and reconcile completed Stripe payments before reopening checkout.

## Product image storage

The internal [storage module](src/modules/storage) stores encoded WebP files under `products/<uuid>.webp`. It returns relative keys so moving the upload directory does not change image references. Admin still uploads to Cloudinary. Store API does not yet accept uploads or serve these files.

### Signed Cloudinary uploads

New Cloudinary images require a signed receipt in every environment. Existing images remain readable, and edits can keep the saved URL for the same product and color without uploading again.

1. Select the Cloudinary product environment containing your images. Copy its cloud name from the Dashboard or reuse the value of the former Admin setting `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME`.
2. Open [Settings → API Keys](https://console.cloudinary.com/app/settings/api-keys). Copy the numeric key and reveal the matching secret from the same row. If needed, choose **Generate New API Key** and complete verification. See [Cloudinary credentials](https://cloudinary.com/documentation/developer_onboarding_faq_find_credentials).
3. Under **Settings → Upload → Upload Presets**, choose **Add Upload Preset**. Name it `ecom_rr_products_signed`, select **Signed** and save. Keep the public ID supplied by Store API (`products/<uuid>`). Leave folder prefixes and public ID rewriting off. Use the [preset](https://cloudinary.com/documentation/upload_presets) to restrict image formats and file size.
4. Set the values below in `apps/store-api/.env` and restart Store API. Never put the secret in a `NEXT_PUBLIC_*` variable, frontend code, or Git.

| Variable                         | Value                                                              |
| -------------------------------- | ------------------------------------------------------------------ |
| `STORE_CLOUDINARY_CLOUD_NAME`    | Cloud name for the product environment                             |
| `STORE_CLOUDINARY_API_KEY`       | Numeric API key for that environment                               |
| `STORE_CLOUDINARY_API_SECRET`    | Matching secret, kept exclusively on the server                    |
| `STORE_CLOUDINARY_UPLOAD_PRESET` | A signed preset name using letters, digits, underscores or hyphens |

In Admin, add an image to a test product, save, and reopen it. Verify the image in the storefront. After confirming signed uploads and checking for other clients, disable the old unsigned `ecom-rr` preset before public deployment. Store API cannot disable it on Cloudinary.

#### Upload flow

1. Send `POST /admin/product-images/prepare` with an Admin session, the configured Admin origin and an empty body or `{}`. The server generates the product image ID, disables overwriting and signs the form fields. Missing or invalid configuration returns HTTP 503.
2. Send the returned `fields` and the file as multipart form data directly to `uploadUrl`. Use [readProductImageUploadReceipt](../../packages/types/src/product-image-upload.ts) to match the response to the prepared image.
3. For each new Cloudinary image in `POST /products` or `PUT /products/:id`, send the receipt object (`public_id`, `version`, `signature`) as the value of `images[color]`. Store API [verifies the signature](https://cloudinary.com/documentation/response_signatures) over the ID and version and constructs the delivery URL for the configured cloud. Only the URL is saved. The receipt proves the provider signed those fields and can be reused. It does not attest to the file contents or identify the uploading administrator.

### Local filesystem

No local configuration is required. With the pnpm commands above, the first write creates `apps/store-api/uploads/products/`. Git ignores the default upload directory. Set `STORE_UPLOAD_DIR` to override the root. Relative paths resolve from the Store API working directory.

On a single server, use an absolute path on a persistent disk outside the application deployment, such as `/mnt/store-data/uploads`. Mount the disk before starting Store API, restrict write access to the service account and back up the files separately from PostgreSQL. When changing the root, copy the existing `products/` directory before restarting the service.

To test storage alone using temporary directories, run this from the repository root.

```sh
pnpm --filter @repo/types build
pnpm --filter store-api exec tsx --test test/storage.integration.test.ts test/product-image-upload.integration.test.ts
```

## Integration tests

The `test:catalog` command runs the entire [Store API integration suite](test), including account, authorization, checkout, webhook and order tests. The tests write to PostgreSQL and simulate Stripe. They do not require a Stripe CLI listener.

Set `STORE_DATABASE_URL` in a separate terminal to point to an empty local test database. Verify the target before running these commands. Keep the development server on a different database so its webhook worker cannot process test events.

```sh
pnpm --filter store-api db:deploy
pnpm --filter store-api db:seed
pnpm --filter store-api test:catalog
```

## Test local accounts

The storefront uses Store API usernames and passwords. Register at `/account/sign-up`, save the recovery code and sign in at `/account/sign-in`. Admin uses a separate Store API session. Sign in at `http://localhost:3001/sign-in` with an administrator account and change your password from the account menu.

New orders belong to the local account ID. Historical orders with Clerk owner IDs remain visible in Admin. Creating an account with a matching username grants no access to those orders or their checkout sessions. Keep the original IDs until ownership can be verified separately.

Use Node.js 24.7+ in the 24.x series for built-in Argon2id. After applying the migrations above, run `pnpm --filter store-api db:generate` if the Prisma client has not been generated yet. The commands use the existing `STORE_DATABASE_URL`. Check the target database before making changes.

### Upgrading existing Store API accounts

Before upgrading a database you want to keep, stop Store API and take a backup. Apply the migrations and regenerate the Prisma client as described above. The username migration assigns each existing local account a random `local-` name. It preserves account IDs, passwords, email details, roles, sessions and order ownership. It does not import Clerk users.

To find your own test username, connect to the local database with psql and enter your existing Store API account ID at the prompt.

```sql
\prompt 'Local account ID: ' account_id
SELECT username FROM "Account" WHERE id = :'account_id';
```

You can also look up a previous test address with `\prompt 'Local test email: ' address` followed by `SELECT username FROM "Account" WHERE email = lower(:'address');`. Keep results private. Use the generated name and the existing password to sign in. Email login is no longer available.

The previous application requires email and cannot create accounts against the new schema. To roll back before accepting new writes, restore the pre-upgrade backup with the previous application. After new writes, preserve them and plan a forward fix.

### Customer registration

Send only `username` and `password` to `POST /auth/register`. Usernames accept 4–30 ASCII letters, digits, underscores or hyphens. Store API trims surrounding whitespace and lowercases names. The names `admin`, `root` and `system` are reserved. Passwords must contain 8–128 Unicode characters and cannot be entirely whitespace. Spaces in a password are preserved.

A new `CUSTOMER` gets HTTP 202 with `status` set to `accepted` and a one-time `recoveryCode`. Registration starts no session and collects no email. Checkout contact details are independent. A taken username returns HTTP 409 with `{"error":"USERNAME_UNAVAILABLE"}` and leaves credentials and roles unchanged. This reveals username availability.

### Store API sessions

| App        | Login                    | Current session      | Guard for `me`           | Logout                    | Cookie lifetime          |
| ---------- | ------------------------ | -------------------- | ------------------------ | ------------------------- | ------------------------ |
| Storefront | `POST /auth/login`       | `GET /auth/me`       | `StorefrontSessionGuard` | `POST /auth/logout`       | `store_session`, 7 days  |
| Admin      | `POST /admin/auth/login` | `GET /admin/auth/me` | `LocalAdminGuard`        | `POST /admin/auth/logout` | `admin_session`, 8 hours |

Use `pnpm --filter store-api dev` or `start:dev` for local testing. These commands default to development mode when `NODE_ENV` is unset. Customers and CLI-created administrators can sign in without email. Existing administrators with an unverified email remain blocked. Use `admin:create` below for a separate Admin test account.

1. Use the same hostname for both apps and Store API during browser testing, for example `localhost` on ports 3000, 3001 and 8004. Send requests with `credentials: 'include'`. API clients must keep a cookie jar and send the exact `Origin` configured by `STORE_CHECKOUT_RETURN_ORIGIN` or `STORE_ADMIN_ORIGIN` on all session routes.
2. Send the registered `username` and `password` as JSON to the corresponding login endpoint. Login and `me` return a public session ID and the account ID, username and role. The secret stays in a host-only HttpOnly, SameSite=Lax cookie. Outside local development, use HTTPS for Secure cookies.
3. Verify `me` returns HTTP 200. Send an empty POST to logout and expect HTTP 204. The next `me` request should return HTTP 401. Logging out only revokes the session for that device and app.

### Change a local password

Customers use `POST /auth/change-password` on the storefront. Administrators must use `POST /admin/auth/change-password` with an Admin session, even if they are signed in on the storefront. Send the matching origin and session cookie. The JSON body accepts only `currentPassword` and `newPassword`. The session identifies the account. The new password must differ from the current one and follow the registration rules.

HTTP 204 clears the requesting app's cookie. The password update and revocation of **all** local sessions for that account commit together, including other devices and the other app. Sign in again with the new password.

An invalid body returns HTTP 400. An invalid session or incorrect current password returns HTTP 401. A rejected origin or an administrator using a storefront session returns HTTP 403. A failed change leaves the previous password intact.

### Customer recovery codes

Save the username and code securely when the API issues a code. A customer has one active code. Store API generates 128 random bits and stores only the SHA-256 digest and issuance time. No endpoint can show the previous code. Keep passwords and codes out of URLs, logs, analytics and support messages.

Both routes below require the storefront origin. Send the listed fields in a JSON body. HTTP 200 returns a new `recoveryCode` once with `Cache-Control: private, no-store`.

| Route                                 | Required fields                                   | Effect                                                                                                                     |
| ------------------------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `POST /auth/recovery-code/regenerate` | `currentPassword` and an active storefront cookie | Replace a lost or exposed code, or issue the first one for a customer created before this migration. Sessions stay active. |
| `POST /auth/reset-password`           | `username`, `recoveryCode`, `newPassword`         | Reset the password, replace the code and revoke all local sessions atomically. Sign in again with the new password.        |

Enter the 32 hexadecimal digits with or without the grouping hyphens. Letter case is ignored. An invalid, used or replaced code returns the same HTTP 401 `INVALID_RECOVERY` as an unknown or ineligible account. Malformed bodies return HTTP 400.

An ordinary password change leaves the saved code valid. Replace it separately if exposure is suspected. If a response is lost after a successful operation, sign in with the current password and regenerate. Losing both the password and the active code leaves no self-service recovery path. This sandbox has no email alerts.

The additive migration leaves both fields empty on existing accounts. Apply it before starting the updated API. If rolling the application back, pause registration and credential changes until the deployed version can invalidate recovery codes on promotion. Preserve any issued digests.

### Registration and login limits

| Action                                      | Limit                                                                                       | When to retry                                      |
| ------------------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| Register                                    | 5 attempts per IP in the last minute and 10 new accounts per IP in the last hour            | After the oldest entry in each full window expires |
| Sign in, change password or regenerate code | 30 requests per IP and 5 failed checks per normalized username, each in a one-minute window | When the relevant window resets                    |
| Reset password with a recovery code         | Same limits in a separate window so failed resets cannot block normal login                 | When the fixed window resets                       |

Invalid request bodies that reach these handlers count toward the IP limit. A taken username uses a registration attempt. Only successful registrations use hourly slots, with capacity reserved while a request is running. A successful login clears completed failures for that username. It leaves the IP counter and other pending checks intact.

HTTP 429 returns `REGISTRATION_RATE_LIMITED`, `LOGIN_RATE_LIMITED` or `RECOVERY_RATE_LIMITED`. Each group allows four concurrent checks. At capacity, registration returns HTTP 503 `REGISTRATION_BUSY` and the other groups return HTTP 429.

All Store API instances using the same PostgreSQL database share these limits across restarts. On Vercel, Store API accepts the visitor IP from the authenticated frontend proxy. Local requests use the socket address. Devices on one network may share an IP limit.

- Each IP and username has a fixed window starting with its first request. Storefront and Admin share the sign-in limits. PostgreSQL reserves capacity atomically before credential checks. Late results cannot clear a newer window. Each process also keeps its own four concurrent slots per group.
- Registration uses rolling windows. An attempt reserves an hourly slot for up to one minute while the password is hashed outside a transaction. Creating the account and extending the reservation to one hour commit together. A failed attempt still counts toward the minute limit.
- If the database cannot admit a request, Store API returns HTTP 503. If a completed credential check cannot update its counter, its reservation expires with the window and the original result is returned.
- The tables store scoped SHA-256 digests of usernames or IPs. Treat these as pseudonymous data. Expired entries stop counting immediately. Each admission query removes up to 16 expired entries from the corresponding table. On an idle database they can remain until traffic resumes.

The [shared limits tests](test/shared-limits.integration.test.ts) run multiple app instances against one local test database. See [integration tests](#integration-tests) for setup.

### Authorization and order ownership

The storefront sends its HTTP-only session cookie to `POST /sessions/create-checkout-session`, `GET /sessions/:sessionId` and `GET /user-orders`. Store API checks the configured storefront origin and active session, and derives ownership from the account ID. The storefront also sends the public session ID as `X-Store-Session-Id`. A mismatch with the cookie returns HTTP 401 so an older tab cannot silently submit checkout under a different login.

The cart remains local to the browser. A confirmed payment clears it only when the Stripe session, storefront session, checkout key and cart contents still match. Signing in again can restore a payment status page without clearing the cart.

The [authorization integration test](test/authorization.integration.test.ts) uses both session guards, PostgreSQL and a simulated Stripe gateway. The [Admin integration tests](test/admin-catalog.integration.test.ts) check local cookies, rejection of bearer tokens and isolation of historical orders.

Deploy or roll back Store API, the storefront and Admin together. Keep local accounts and order IDs intact when reverting application code. Older Clerk-based clients cannot show local orders to customers.

### Manage local accounts

Open [Users](http://localhost:3001/users) with an active Admin session. The following routes require that session and the configured Admin origin.

- `GET /admin/accounts?search=alex&page=1&pageSize=10` searches usernames by case-insensitive substring. Pages start at 1 and default to 10 accounts, with a maximum of 50. The response contains `items`, `total` and `pageSize`.
- `GET /admin/accounts/:id` returns the same fields as a list entry. Only the ID, username, role, registration date and disable date are exposed.
- `PUT /admin/accounts/:id/status` accepts `{"disabled":true}` or `{"disabled":false}` for customers only. Disabling an account revokes all its sessions in the same transaction and blocks sign-in and password recovery. Reactivating it requires a fresh sign-in. Both operations preserve orders.

Administrators are read-only in Users. These routes cannot delete accounts, change roles or reset passwords. Only local accounts appear here. Clerk accounts are not imported by this feature.

### Operator commands

Run these from the repository root in a trusted interactive terminal. Enter the username at the prompt. Keep passwords out of shell arguments and history.

| Command                                        | Effect                                                                                                                                             |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm --filter store-api admin:create`         | Enter the password twice and type `CREATE` to provision a separate administrator without email. Existing names are refused.                        |
| `pnpm --filter store-api admin:reset-password` | For a forgotten administrator password, enter a replacement twice and confirm with `RESET`. This revokes all local sessions for the administrator. |
| `pnpm --filter store-api admin:promote`        | Type `PROMOTE` to grant Admin to an enabled customer with a password and a verified email. New public accounts cannot qualify yet.                 |
| `pnpm --filter store-api admin:demote`         | Type `DEMOTE` to return an administrator to customer access. At least one eligible administrator with a password must remain.                      |

**Demotion matters for accounts without email.** You cannot promote the same account again until it has a verified email. There is currently no self-service verification flow.

Promotion and demotion clear recovery codes and revoke the account's local sessions in the same transaction. Administrators cannot use customer recovery. No HTTP endpoint grants these privileges. Access to the terminal and database credentials controls who can run the commands. Separate operator and application database privileges before deployment.

## Browse the catalog

The public endpoints are `GET /products`, `GET /products/:id`, and `GET /categories`.

`GET /categories` lists only categories with at least one active product. Archiving the last active product hides the category from storefront filters. Restoring a product makes it visible again.

With Store API running, start the storefront from a second terminal at the repository root.

```sh
pnpm --filter client dev
```

Open `http://localhost:3000/products` to browse the seeded catalog. The storefront uses `http://localhost:8004` by default. Use the same hostname for both apps during local development so the browser sends the session cookie. Set `NEXT_PUBLIC_STOREFRONT_CATALOG_URL` to use Store API at another address, then restart the storefront.

For checkout, set `STORE_CHECKOUT_RETURN_ORIGIN` in `apps/store-api/.env` to the storefront origin you open in the browser. With the default storefront port, use `http://localhost:3000`. The browser stores carts by origin, and Stripe keeps the return URL saved when the session was created.

If Turbopack cannot start its file watcher, run `WATCHPACK_POLLING=1000 pnpm --filter client exec next dev --webpack --hostname localhost --port 3000`.

### Copy the local catalog to Neon

Run these operator commands from the repository root. They reuse existing Cloudinary delivery URLs. They never upload or delete files, and they leave the Admin signed upload checks in place. Keep the local `STORE_DATABASE_URL` and `STORE_CLOUDINARY_CLOUD_NAME` in `apps/store-api/.env`. Use a temporary `CATALOG_TARGET_URL` in your terminal for the destination. No Vercel settings change.

1. Start local PostgreSQL. Export the active products and their categories to a new private directory outside the repository. The export omits local IDs, timestamps, archived products, accounts, orders and payments. Every selected color needs a versioned Cloudinary URL in the configured cloud.

   ```zsh
   catalog_dir=$(mktemp -d "$HOME/ecom-catalog.XXXXXXXX")
   catalog="$catalog_dir/products.json"
   pnpm --filter store-api catalog:export "$catalog"
   ```

2. In the same terminal, paste the target Neon branch's pooled or direct connection string at the hidden prompt. Use the existing `store_runtime` role with its catalog grants and keep the TLS parameters. Check the host and database printed by the command. Use the same host for preview and apply because the review code includes the destination.

   ```zsh
   read -rs 'CATALOG_TARGET_URL?Neon target URL: '
   echo
   export CATALOG_TARGET_URL
   pnpm --filter store-api catalog:import --dry-run "$catalog"
   ```

   The preview reads the full destination catalog, including archived rows. It matches categories by slug and products by category slug and trimmed, case-insensitive name. Review new names carefully. A renamed product can look like a new product. Conflicting details, ambiguous matches and archived matches stop the import. An existing product keeps its ID, price, size order and default color. The importer can append missing colors and replace a URL only when both images have identical bytes. Each run downloads images for validation.

3. Review the proposed changes. To apply them, replace `REVIEW_CODE` with the code printed by that dry run. Skip this step when no changes are planned. A changed target, catalog or image requires another preview.

   ```zsh
   pnpm --filter store-api catalog:import --apply "$catalog" REVIEW_CODE
   ```

   Apply briefly locks the two catalog tables, checks for concurrent edits and writes a private `products.json.before-*.json` backup beside the export before changing any rows. All database writes share one transaction. A failed transaction rolls back. The backup preserves IDs and timestamps for manual recovery. Keep it separate from import files.

4. Verify the result in the same terminal. If the connection dropped during apply or verification failed, repeat **only this read-only check** before deciding whether to apply again.

   ```zsh
   pnpm --filter store-api catalog:import --dry-run "$catalog"
   ```

   Expect zero categories to add, zero products to add and zero products to update. If changes remain, review the new plan and code. For file errors, check the absolute path and exported JSON. For database errors, check the host, role and permissions. For a Cloudinary timeout, retry the preview. Image numbers count unique URLs in export order, followed by any existing URLs being compared.

5. Check the images in Admin and on the storefront, then run `unset CATALOG_TARGET_URL`.

Before removing a duplicate from Cloudinary, confirm the files are identical and check both databases for references, including archived products. Backups store image URLs, so use the retained URL if you restore a product after deleting its old image. A cart saved in the browser before the transfer can also hold the old URL. Remove and re-add that item to refresh its thumbnail.

## Manage the catalog in Admin

Use `POST /admin/auth/login` with an enabled administrator account. Send the resulting `admin_session` cookie and the exact `STORE_ADMIN_ORIGIN` (default `http://localhost:3001`) for dashboard, orders, payment issues, and protected catalog requests. Use `credentials: 'include'` in the browser. An invalid or missing origin returns HTTP 403. A missing, expired or revoked Admin session returns HTTP 401, as does a disabled or demoted account. Storefront sessions cannot grant Admin access.

Start Admin from a separate terminal at the repository root.

```sh
pnpm --filter admin dev
```

The [Admin dashboard](http://localhost:3001) reads `GET /admin/dashboard` in one request. Its `totals` count customer accounts (including disabled accounts), non-archived products, all categories and all confirmed orders. The same response includes the last eight UTC months of confirmed order counts, up to five recent confirmed orders and up to five recent active products.

The `paymentIssues` summary counts all supported Stripe events that are overdue or need manual review. The detail page's 25-event limit does not apply to these totals. A pending event is overdue once its `nextAttemptAt` is at least 60 seconds in the past, even if the first attempt has yet to run.

Sign in at `http://localhost:3001/sign-in`, then open **Catalog → Categories**. `GET /categories/admin` includes every category. The table uses `activeProductCount` for storefront visibility and `productCount` for the total, including archived products. Only categories with zero total products can be deleted.

To check a category rename, edit the name of **Shoes** while keeping its slug, then refresh the storefront's `/products` page and select the renamed filter. The same active products should appear. Restore the name to **Shoes** after the check.

For local cookie-based requests, set `NEXT_PUBLIC_ADMIN_CATALOG_URL=http://localhost:8004` in `apps/admin/.env` and restart Admin. Use the same hostname in the browser and API URLs.

Open `http://localhost:3001/products` to check the product list. Add a sample product with an existing category, a whole-dollar price, and an image for each color. See [product image setup](../admin/README.md#product-images) for the Cloudinary preset. The product should appear in Admin and in its storefront category and detail page.

To verify editing, open a seeded product with **Edit** and change its price. Refresh its storefront detail page to see the update, then restore the original price from Admin.

To verify archiving, click **Archive** on a sample product. After refreshing the storefront, the product is hidden from listings and search, and its detail URL returns a not-found page. Admin keeps the product visible and editable with an **Archived** status. Choose **Restore** to bring it back at the same URL. An archived product still belongs to its category, so move it to another category before deleting that category.

The catalog test command also verifies Admin access using PostgreSQL sessions, category writes and foreign-key behavior, and product creation, editing, archiving, and restoration in local PostgreSQL.

## Checkout Sessions in Stripe test mode

For browser checkout, configure the [storefront publishable key](../../README.md#storefront) and the Store API sandbox key from the same Stripe sandbox. See [integration tests](#integration-tests) for a local test without Stripe credentials.

The checkout service uses `STORE_STRIPE_TEST_SECRET_KEY` for its Stripe sandbox and `STORE_CHECKOUT_RETURN_ORIGIN` for the storefront return URL. It saves the cart prices, Stripe request, and sandbox account before creating a Session. Each customer and request key identifies one attempt. A retry uses the saved amount and original sandbox. An unresolved attempt older than the safe retry window requires reconciliation.

A restricted sandbox key needs permission to read the account, create and retrieve Checkout Sessions, and read the expanded PaymentIntent for status checks.

### Recover an interrupted checkout

`POST /sessions/create-checkout-session` accepts a cart and a `source` of `cart` (default) or `buy-now`. The original idempotency key still identifies a retry. With a fresh key, Store API looks for the signed-in customer's latest matching attempt using the source, products, sizes, colors and quantities. It checks confirmed orders for 24 hours after confirmation. Attempts without an order stay eligible for review even after 24 hours. Older records created without a source require the original key for discovery.

HTTP 409 with `CHECKOUT_REVIEW_REQUIRED` returns the earlier attempt ID, timestamp, total in minor units, currency, payment status and allowed action. Send `decision: { attemptId, action }` with the same cart and source. Store API verifies the decision again.

- `resume` reuses an open Session. If setup was interrupted before the Session ID was saved, it can retry the original Stripe request with the same Stripe key for up to 23 hours.
- `new` requires a fresh client key and a confirmed order, verified failure or verified expiration. The new checkout uses current catalog prices.
- `check` refreshes the status without starting payment. Processing and uncertain payments block a separate purchase.

Store API locks the customer's account row during lookup and insertion. Stripe calls happen outside the transaction. Before creating a separate purchase, Store API checks that the reviewed attempt is still the latest match under the lock.

### Check a customer's payment status

`GET /sessions/:sessionId` checks ownership before looking up payment data. A saved order always wins. Otherwise Store API checks the original Stripe sandbox, Session, checkout references, amount, currency and any previously linked PaymentIntent. This read never creates an order or starts a new payment.

| Payment status | Meaning                                                                                                                                   |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `OPEN`         | The verified, unpaid Session can proceed to confirmation. A declined card on an open Session can still be replaced.                       |
| `PROCESSING`   | The payment is in progress or awaiting capture, or Stripe reports a completed, paid Session and the webhook has yet to confirm the order. |
| `SUCCEEDED`    | PostgreSQL contains a confirmed order. Refunds and disputes are reported separately.                                                      |
| `FAILED`       | A completed, unpaid Session has a PaymentIntent that requires a payment method and records a payment error.                               |
| `EXPIRED`      | Stripe confirms expiry of an unpaid Session with no active payment.                                                                       |
| `UNKNOWN`      | The lookup failed or the evidence is insufficient or inconsistent. Check again before attempting payment.                                 |

The storefront requires both `OPEN` and `orderStatus: PENDING` before confirming payment. The return page checks full status on entry and on manual recheck. While waiting for confirmation, it calls `GET /sessions/:sessionId?view=order` every two seconds for up to 30 seconds. This returns only `orderStatus` (`PENDING` or `CONFIRMED`) from PostgreSQL. A polling timeout never means payment failed.

## Receive Stripe test webhooks locally

Apply the Store API migrations with `pnpm --filter store-api db:deploy`. Run Stripe CLI in the same sandbox as the Checkout Session key.

```sh
stripe listen --events checkout.session.completed,checkout.session.async_payment_succeeded,refund.created,refund.updated,refund.failed,charge.dispute.created,charge.dispute.updated,charge.dispute.closed \
  --forward-to http://127.0.0.1:8004/webhooks/stripe
```

Set `STRIPE_WEBHOOK_SECRET` in `apps/store-api/.env` to the signing secret printed by Stripe CLI and start or restart Store API. Keep the listener running while you test.

The endpoint verifies the original request bytes and saves the event ID, type, timestamps, and Checkout Session, Refund, or Dispute ID in PostgreSQL. Each event ID gets one inbox row. A successful response confirms receipt.

## Confirm orders from Stripe events

Locally, Store API polls the inbox every five seconds. On Vercel, the queue triggers the same processing for saved `checkout.session.completed` and `checkout.session.async_payment_succeeded` events. The worker retrieves the current Checkout Session from Stripe and checks the sandbox account, Session, amount, and currency against the saved checkout attempt. A paid Session creates one order from the saved cart snapshot and marks the inbox event processed in the same PostgreSQL transaction.

Temporary failures retry with backoff. Inbox rows in `NEEDS_REVIEW` contain a reason code in `lastError` for events that need investigation. In Admin, open **Sales → Payment issues** to inspect Stripe reference IDs, reason codes and next attempt times. `GET /admin/payment-issues` returns up to 25 supported events. Overdue attempts (`isOverdue`) and manual reviews appear first, followed by scheduled retries. Each group lists the newest events first. For pending events, `nextRetryAt` gives the scheduled time, including an overdue first attempt.

The [order confirmation tests](test/order-confirmation.integration.test.ts) exercise duplicate deliveries, retries and transaction rollback.

### Investigate a payment with no order

Ask the customer to check **My orders** and avoid another payment. Collect the approximate time, amount and currency through a trusted channel. Never request card details or a Checkout client secret.

1. **Check the environment.** Match the customer's account, Stripe sandbox and database. A local and a deployed API can receive the same sandbox event. A local purchase may appear as `CHECKOUT_ATTEMPT_MISMATCH` on the deployed API. Check the original database before taking action.
2. **Find the original Session.** In Stripe, locate the payment or checkout event by time and amount. Compare its Session ID, `client_reference_id` and `metadata.checkoutAttemptId` with the saved attempt. Both references should equal the attempt UUID. If the Session ID was never saved, use the attempt UUID to match the Stripe event. Verify the owner, sandbox account, amount in minor units, currency and any saved PaymentIntent ID. Time and amount alone cannot identify a purchase.
3. **Check confirmation.** Replace the two placeholders below with the verified attempt UUID and Session ID from Stripe. The query uses the Stripe value to find inbox events if the attempt lacks a saved Session ID. In **Admin → Sales → Payment issues**, check the event ID, reason and next retry time.

```sql
SELECT a."createdAt", a."amountTotal", a.currency, a."stripeSessionId",
       a."stripePaymentIntentId", o."confirmedAt",
       e.id AS "eventId", e."eventType", e.status, e."lastError", e."nextAttemptAt"
FROM "CheckoutAttempt" a
LEFT JOIN "Order" o ON o."checkoutAttemptId" = a.id
LEFT JOIN "StripeWebhookInboxEvent" e
  ON e."stripeSessionId" = COALESCE(a."stripeSessionId", '<verified-session-id>')
WHERE a.id = '<attempt-uuid>'::uuid;
```

- **Confirmed order** — Verify it belongs to the customer. Check their signed-in account and order history.
- **Paid in Stripe, no order** — Check delivery of `checkout.session.completed` or `checkout.session.async_payment_succeeded` to the correct endpoint. With no inbox row, check the listener, signing secret and delivery response. A `PENDING` row should be retried by the worker. For `NEEDS_REVIEW` or a processed event without an order, inspect the reason, payment status and any later success event. Repeated delivery of a recorded checkout event does not reset its processing state.
- **Outcome uncertain** — A missing Session ID after 23 hours requires manual investigation. The original key returns `CHECKOUT_RECONCILIATION_REQUIRED`. A new tab receives `review.requiresReconciliation` on the matching checkout. Both paths suppress payment retries. Keep the original records intact. Do not create another charge, insert an order manually or reset the inbox to force a retry.

### Link existing orders to their Stripe payments

New order confirmations save the Stripe PaymentIntent ID along with the Checkout Session. If a verified paid Session lacks a PaymentIntent ID, the order remains visible and the event appears in **Payment Issues**.

Apply the migrations and preview links for existing Store API orders from the repository root.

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
3. Add a seeded product as a guest and open `/cart`. Sign in or register, save the recovery code and sign in. Verify that the same cart is ready for checkout. Enter test shipping details. If Stripe.js fails to load, retry from the payment step. No Checkout Session is requested until the script loads.
4. Verify the test card instructions appear above the Stripe form. Use the [demo checkout details](../../README.md#try-the-demo) and select **Simulate payment**. Wait for **Demo order confirmed** on the return page, then refresh it. Check that the cart is empty and `/orders` shows one matching order with the correct amount. Sign out and confirm that opening `/orders` requires a fresh sign-in.
5. Open `http://localhost:3001/orders` as an administrator and match the order ID and amount with the storefront. Admin reads confirmed orders from `NEXT_PUBLIC_ADMIN_CATALOG_URL`.
6. Issue a partial refund for that payment in Stripe Dashboard, wait for the webhook worker, then reload both order pages and compare the refunded amount. Issue the remaining refund to check the fully refunded order.
7. Place a separate order with Stripe's asynchronous dispute test card `4061 2199 4639 3810`. Refresh the two order pages once the dispute appears in Stripe Dashboard. In the sandbox Dashboard, use `winning_evidence` or `losing_evidence` in the **Additional information** field and submit it to simulate closure. Refresh both pages and compare the outcome. [Stripe dispute testing instructions](https://docs.stripe.com/testing#disputes)
