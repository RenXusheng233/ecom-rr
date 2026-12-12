export const adminStoreApiUrl = (
  process.env.NEXT_PUBLIC_ADMIN_CATALOG_URL || 'http://127.0.0.1:8004'
).replace(/\/+$/, '')
