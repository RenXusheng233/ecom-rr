const storefrontCatalogUrl = process.env.NEXT_PUBLIC_STOREFRONT_CATALOG_URL
const legacyProductServiceUrl = process.env.NEXT_PUBLIC_PRODUCT_SERVICE_URL

// Older local previews passed the Store API URL through the product service setting.
const usesLocalStoreApi =
  /^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):8004\/?$/i.test(
    legacyProductServiceUrl ?? '',
  )

export const catalogApiUrl = storefrontCatalogUrl || legacyProductServiceUrl
export const isCatalogPreview =
  Boolean(storefrontCatalogUrl) || usesLocalStoreApi
