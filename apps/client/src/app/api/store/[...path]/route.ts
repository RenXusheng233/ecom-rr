import { forwardStoreRequest } from '@repo/store-proxy'

function forward(request: Request) {
  return forwardStoreRequest(request, {
    site: 'storefront',
    apiOrigin: process.env.NEXT_PUBLIC_STOREFRONT_CATALOG_URL,
    secret: process.env.STORE_STOREFRONT_PROXY_SECRET,
  })
}

export { forward as GET, forward as POST }
