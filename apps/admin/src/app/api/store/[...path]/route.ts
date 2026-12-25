import { forwardStoreRequest } from '@repo/store-proxy'

function forward(request: Request) {
  return forwardStoreRequest(request, {
    site: 'admin',
    apiOrigin: process.env.NEXT_PUBLIC_ADMIN_CATALOG_URL,
    secret: process.env.STORE_ADMIN_PROXY_SECRET,
  })
}

export { forward as GET, forward as POST, forward as PUT, forward as DELETE }
