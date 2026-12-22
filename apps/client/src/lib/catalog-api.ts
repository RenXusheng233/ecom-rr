export const catalogOrigin = (
  process.env.NEXT_PUBLIC_STOREFRONT_CATALOG_URL || 'http://localhost:8004'
).replace(/\/+$/, '')

export const storeApiUrl =
  process.env.NEXT_PUBLIC_STORE_API_PROXY === '1' ? '/api/store' : catalogOrigin

export const storeApiCartScope = `store-api:${catalogOrigin}`

const stripePublishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
export const stripeTestPublishableKey = stripePublishableKey?.startsWith(
  'pk_test_',
)
  ? stripePublishableKey
  : undefined
