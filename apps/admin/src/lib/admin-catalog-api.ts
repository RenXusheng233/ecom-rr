const storeApiCatalogUrl = process.env.NEXT_PUBLIC_ADMIN_CATALOG_URL

export const adminCatalogApiUrl =
  storeApiCatalogUrl || process.env.NEXT_PUBLIC_PRODUCT_SERVICE_URL
export const usesStoreApiCatalog = Boolean(storeApiCatalogUrl)
export const adminStoreApiUrl = (
  storeApiCatalogUrl || 'http://127.0.0.1:8004'
).replace(/\/+$/, '')
