# Admin dashboard

The Next.js dashboard runs at [localhost:3001](http://localhost:3001). It uses a separate Store API session and requires an account with the `ADMIN` role.

## Run locally

Complete the [local setup](../../README.md#local-development) and check the [Admin environment](../../README.md#admin). If Store API is already running and you need to start Admin separately, run this from the repository root.

```bash
pnpm --filter admin dev
```

[Sign in](http://localhost:3001/sign-in) with an administrator account. Storefront registration creates a customer. To create your first administrator, run `pnpm --filter store-api admin:create` in a trusted terminal after database setup. See [operator commands](../store-api/README.md#operator-commands) for password resets and role changes.

## Dashboard tasks

| Page                                                 | What you can do                                                                               |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| [Products](http://localhost:3001/products)           | Create and edit products, archive listings and restore them at the same URLs.                 |
| [Categories](http://localhost:3001/categories)       | Manage categories. Move all products, including archived ones, before deleting a category.    |
| [Orders](http://localhost:3001/orders)               | Review confirmed orders, successful refund totals and dispute status.                         |
| [Payment Issues](http://localhost:3001/payment-sync) | Inspect Stripe events awaiting retry or manual review.                                        |
| [Users](http://localhost:3001/users)                 | Search local accounts and disable or reactivate customers. Administrators are read-only here. |
| [Account](http://localhost:3001/account)             | Change your administrator password.                                                           |

Disabling a customer revokes all their sessions and preserves their orders. Reactivation requires a fresh sign-in. See [account management](../store-api/README.md#manage-local-accounts) for the API behavior.

## Product images

The [product form](src/components/ProductForm.tsx) uploads images directly to Cloudinary using the cloud named by `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` and the unsigned upload preset `ecom-rr`. Configure that preset in the same cloud before testing uploads. Each product color needs an image.

Seeded products use files in [public/products](public/products). You can test [catalog editing and archiving](../store-api/README.md#manage-the-catalog-in-admin) without configuring uploads.
