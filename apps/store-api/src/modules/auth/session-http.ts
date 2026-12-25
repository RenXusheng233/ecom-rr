import { ForbiddenException } from '@nestjs/common'
import type { IncomingMessage } from 'node:http'
import { getAdminOrigin } from '../../config/admin-origin'
import { getStorefrontOrigin } from '../../config/storefront-origin'
import type { SessionScope } from '../../generated/prisma/client'
import { proxyClientIp } from './proxy-request'
import type { SessionContext } from './session.service'

const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]'])
const loopbackAddresses = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

function isLocalDevelopment(request: IncomingMessage, origin: URL) {
  const host = request.headers.host ?? ''
  return (
    process.env.NODE_ENV === 'development' &&
    loopbackHosts.has(origin.hostname) &&
    /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host) &&
    loopbackAddresses.has(request.socket.remoteAddress ?? '') &&
    !request.headers.forwarded &&
    !request.headers['x-forwarded-for'] &&
    !request.headers['x-forwarded-host']
  )
}

function readToken(cookie: string | undefined, name: string) {
  const matches = cookie
    ?.split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith(name + '='))
  if (matches?.length !== 1) return
  const token = matches[0]!.slice(name.length + 1)
  return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : undefined
}

export function sessionCookieName(scope: SessionScope) {
  return scope === 'ADMIN' ? 'admin_session' : 'store_session'
}

export function sessionContext(
  request: IncomingMessage,
  scope: SessionScope,
): SessionContext & { clientIp: string } {
  const hosted = process.env.VERCEL === '1'
  const expected = scope === 'ADMIN' ? getAdminOrigin() : getStorefrontOrigin()
  const origin = expected && URL.parse(expected)
  // Cookies are shared across ports. Require the exact trusted web origin even on login.
  if (
    !origin ||
    (hosted && origin.protocol !== 'https:') ||
    !['http:', 'https:'].includes(origin.protocol) ||
    request.headers.origin !== origin.origin
  ) {
    throw new ForbiddenException({ error: 'INVALID_ORIGIN' })
  }
  return {
    scope,
    clientIp: hosted
      ? proxyClientIp(request, scope)
      : (request.socket.remoteAddress ?? 'unknown'),
    localDevelopment: !hosted && isLocalDevelopment(request, origin),
    token: readToken(request.headers.cookie, sessionCookieName(scope)),
  }
}
