import { isIP } from 'node:net'

type Site = 'storefront' | 'admin'
type ProxyConfig = {
  site: Site
  apiOrigin: string | undefined
  secret: string | undefined
}

// Only browser endpoints belong here. Public catalog reads and Stripe webhooks
// go straight to Store API. Each method and path must match as a pair.
const routes: Record<Site, Record<string, RegExp>> = {
  storefront: {
    GET: /^\/(auth\/me|user-orders|sessions\/cs_[\w-]+)$/,
    POST: /^\/(auth\/(register|login|logout|change-password|reset-password|recovery-code\/regenerate)|sessions\/create-checkout-session)$/,
  },
  admin: {
    GET: /^\/(admin\/(auth\/me|accounts(\/[\w-]+)?|dashboard|payment-issues)|orders|categories\/admin|products\/admin(\/\d+)?)$/,
    POST: /^\/(admin\/(auth\/(login|logout|change-password)|product-images\/prepare)|products|categories)$/,
    PUT: /^\/(admin\/accounts\/[\w-]+\/status|products\/\d+(\/archive)?|categories\/\d+)$/,
    DELETE: /^\/categories\/\d+$/,
  },
}

const cacheControl = 'private, no-store'

function error(status: number) {
  return Response.json(
    { error: 'STORE_PROXY_ERROR' },
    { status, headers: { 'Cache-Control': cacheControl } },
  )
}

export async function forwardStoreRequest(
  request: Request,
  config: ProxyConfig,
) {
  const { site, secret, apiOrigin } = config
  const { method, headers } = request
  const url = new URL(request.url)
  const path = url.pathname.slice('/api/store'.length)
  if (
    process.env.VERCEL !== '1' ||
    !url.pathname.startsWith('/api/store/') ||
    !routes[site][method]?.test(path)
  )
    return error(404)

  const api = apiOrigin && URL.parse(apiOrigin)
  if (
    !api ||
    api.protocol !== 'https:' ||
    api.href !== api.origin + '/' ||
    !secret ||
    !/^[a-f0-9]{64}$/.test(secret)
  )
    return error(503)

  // Store API independently checks this origin against the configured site.
  // Browsers normally omit Origin on same-origin GET requests.
  const host = headers.get('host')
  const origin = 'https://' + host
  const source = headers.get('origin')
  const fetchSite = headers.get('sec-fetch-site')
  if (
    !host ||
    (fetchSite && fetchSite !== 'same-origin') ||
    (source !== origin &&
      !(method === 'GET' && source === null && fetchSite === 'same-origin'))
  ) {
    return error(403)
  }
  const ip = headers.get('x-vercel-forwarded-for')
  if (!ip || !isIP(ip)) return error(403)

  const upstream = new Headers({
    origin,
    'x-store-proxy-secret': secret,
    'x-store-client-ip': ip,
  })
  const name = site === 'admin' ? 'admin_session' : 'store_session'
  const cookies =
    headers
      .get('cookie')
      ?.split(';')
      .map((c) => c.trim())
      .filter((c) => c.startsWith(name + '=')) ?? []
  if (cookies.length > 1) return error(400)
  if (cookies[0]) upstream.set('cookie', cookies[0])
  if (site === 'storefront') {
    for (const key of ['idempotency-key', 'x-store-session-id']) {
      const value = headers.get(key)
      if (value !== null) upstream.set(key, value)
    }
  }
  const write = method === 'POST' || method === 'PUT'
  if (write) {
    if (
      headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !==
      'application/json'
    )
      return error(415)
    upstream.set('content-type', 'application/json')
  }

  try {
    const response = await fetch(api.origin + path + url.search, {
      method,
      headers: upstream,
      body: write ? await request.arrayBuffer() : undefined,
      redirect: 'error',
      cache: 'no-store',
      signal: request.signal,
    })
    const result = new Headers({
      'Cache-Control': cacheControl,
      'Content-Type': 'application/json',
    })
    for (const cookie of response.headers.getSetCookie()) {
      if (cookie.startsWith(name + '=')) result.append('Set-Cookie', cookie)
    }
    return new Response(response.body, {
      status: response.status,
      headers: result,
    })
  } catch {
    return error(502)
  }
}
