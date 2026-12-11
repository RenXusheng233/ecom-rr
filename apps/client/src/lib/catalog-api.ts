const storefrontCatalogUrl = process.env.NEXT_PUBLIC_STOREFRONT_CATALOG_URL
const legacyProductServiceUrl = process.env.NEXT_PUBLIC_PRODUCT_SERVICE_URL

// Older local previews passed the Store API URL through the product service setting.
const usesLocalStoreApi =
  /^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):8004\/?$/i.test(
    legacyProductServiceUrl ?? '',
  )

export const catalogApiUrl = storefrontCatalogUrl || legacyProductServiceUrl
const usesStoreApiCatalog = Boolean(storefrontCatalogUrl) || usesLocalStoreApi

export const usesStoreApiCheckout =
  usesStoreApiCatalog &&
  process.env.NEXT_PUBLIC_STOREFRONT_CHECKOUT_ENABLED === 'true' &&
  process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.startsWith('pk_test_') ===
    true

const storeApiUrl = usesStoreApiCheckout
  ? catalogApiUrl?.replace(/\/+$/, '')
  : undefined
export const storeApiCartScope = storeApiUrl ? `store-api:${storeApiUrl}` : null
export const isCatalogPreview = usesStoreApiCatalog && !usesStoreApiCheckout
export const checkoutApiUrl =
  storeApiUrl ?? process.env.NEXT_PUBLIC_PAYMENT_SERVICE_URL
export const ordersApiUrl =
  storeApiUrl ?? process.env.NEXT_PUBLIC_ORDER_SERVICE_URL
