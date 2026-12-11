export const storeApiUrl = (
  process.env.NEXT_PUBLIC_STOREFRONT_CATALOG_URL || 'http://127.0.0.1:8004'
).replace(/\/+$/, '')

export const storeApiCartScope = `store-api:${storeApiUrl}`

const stripePublishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
export const stripeTestPublishableKey = stripePublishableKey?.startsWith(
  'pk_test_',
)
  ? stripePublishableKey
  : undefined
