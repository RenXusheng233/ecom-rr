# Admin dashboard

The Next.js dashboard runs at [localhost:3001](http://localhost:3001). It uses a separate Store API session and requires an account with the `ADMIN` role.

## Run locally

Complete the [local setup](../../README.md#local-development) and check the [Admin environment](../../README.md#admin). If Store API is already running and you need to start Admin separately, run this from the repository root.

```bash
pnpm --filter admin dev
```

[Sign in](http://localhost:3001/sign-in) with an administrator account. Storefront registration creates a customer. To create your first administrator, run `pnpm --filter store-api admin:create` in a trusted terminal after database setup. See [operator commands](../store-api/README.md#operator-commands) for password resets and role changes.

## Dashboard tasks

The [store overview](http://localhost:3001) shows registered customers (including disabled customers and excluding administrators), active products, all categories including empty ones, and all confirmed orders. Select any total to open its management page.

**Payment Issues** counts Stripe events that need manual review or are at least one minute past their scheduled processing time. This includes overdue first attempts. A clear summary can still have retries scheduled for later. Open the page to inspect up to 25 events.

The chart compares confirmed orders for the current month to date, the previous month and the full eight-month period in UTC. Refunded orders still count as confirmed. The lists show up to five recent orders and five active products. Order amounts show the original total. Open **Orders** for refunds and disputes.

| Page                                                 | What you can do                                                                               |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| [Products](http://localhost:3001/products)           | Create and edit products, archive listings and restore them at the same URLs.                 |
| [Categories](http://localhost:3001/categories)       | Manage categories. Move all products, including archived ones, before deleting a category.    |
| [Orders](http://localhost:3001/orders)               | Review confirmed orders, successful refund totals and dispute status.                         |
| [Payment Issues](http://localhost:3001/payment-sync) | Inspect overdue Stripe events, manual reviews and scheduled retries.                         |
| [Users](http://localhost:3001/users)                 | Search local accounts and disable or reactivate customers. Administrators are read-only here. |
| [Account](http://localhost:3001/account)             | Change your administrator password.                                                           |

Disabling a customer revokes all their sessions and preserves their orders. Reactivation requires a fresh sign-in. See [account management](../store-api/README.md#manage-local-accounts) for the API behavior.

## Product images

Follow the [signed Cloudinary setup](../store-api/README.md#signed-cloudinary-uploads) in Store API. Admin no longer reads `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME`. Keep all Cloudinary credentials out of Admin's environment.

The [product form](src/components/ProductForm.tsx) requests signed upload instructions from Store API and sends each file directly to Cloudinary. Choose an image for each new color. Check **Uploaded** and the filename before saving. If a replacement fails, the row for that color shows the error and identifies the image it kept. You can retry the same file.

Filenames appear only in the current form. Reopening a saved product shows **Current image**. Uploading a file and saving the product are separate operations. Closing the form without saving can leave an unused image in Cloudinary.

Seeded products use files in [public/products](public/products). You can test [catalog editing and archiving](../store-api/README.md#manage-the-catalog-in-admin) without configuring uploads.
