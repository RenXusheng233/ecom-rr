# Storefront

The customer-facing Next.js app runs at [localhost:3000](http://localhost:3000). It uses Store API for accounts, products, checkout and order history.

## Run locally

Complete the [local setup](../../README.md#local-development) and check the [storefront environment](../../README.md#storefront). If you already started the workspace with `pnpm dev`, the storefront is running.

If Store API is running separately, start the storefront from the repository root.

```bash
pnpm --filter client dev
```

## Customer accounts

[Register](http://localhost:3000/account/sign-up) with a username and password. Save the recovery code before continuing to [sign in](http://localhost:3000/account/sign-in). Registration does not require an email address.

- [My account](http://localhost:3000/account) lets you change your password or replace your recovery code. Replacing a code invalidates the previous one.
- [Reset password](http://localhost:3000/account/forgot-password) requires your username and saved code. A successful reset signs you out on all devices and issues a new code.
- [Orders](http://localhost:3000/orders) shows purchases belonging to your signed-in account.

## Cart and checkout

Browse [Products](http://localhost:3000/products) and add a product as a guest. The browser keeps the cart through sign-in. Without a Stripe test publishable key, [Cart](http://localhost:3000/cart) shows **Checkout unavailable**.

The storefront is a demo. Use fictional shipping details and the [Stripe test card shown at checkout](../../README.md#try-the-demo). **Simulate payment** creates a sandbox payment. No real money changes hands and no products ship.

To test recovery, close the tab at the payment step. Sign in with the same account and return to payment with the same products, variants and quantities. Use the same purchase path, either the cart or **Buy this item**. Review the earlier total and select **Resume checkout** for an open checkout. If payment is still processing, use **Check status again** or **View my orders**. After confirmation, **Start a separate purchase** begins another order at current prices.

For local testing, follow the [checkout walkthrough](../store-api/README.md#test-checkout-and-orders-in-the-browser). Store API calculates the total from the catalog and confirms the order after processing the Stripe webhook. If confirmation stalls, check the [local listener](../store-api/README.md#receive-stripe-test-webhooks-locally) and ask an administrator to check **Payment Issues**.

The page routes live in [src/app](src/app). The [Store API client settings](src/lib/catalog-api.ts) define the API URL and cart storage scope.
