export function getStorefrontOrigin() {
  const url = URL.parse(
    process.env.STORE_CHECKOUT_RETURN_ORIGIN ?? 'http://localhost:3002',
  )
  if (
    !url ||
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    return null
  return url.origin
}
