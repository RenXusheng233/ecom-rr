import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common'
import { timingSafeEqual } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import { isIP } from 'node:net'
import type { SessionScope } from '../../generated/prisma/client'

// The second network hop identifies the frontend server. Only that site's
// authenticated proxy can vouch for the visitor address from the first hop.
export function proxyClientIp(request: IncomingMessage, scope: SessionScope) {
  const storefront = process.env.STORE_STOREFRONT_PROXY_SECRET
  const admin = process.env.STORE_ADMIN_PROXY_SECRET
  const secret = scope === 'ADMIN' ? admin : storefront
  if (!secret || !/^[a-f0-9]{64}$/.test(secret) || admin === storefront) {
    throw new ServiceUnavailableException({ error: 'PROXY_NOT_CONFIGURED' })
  }

  const supplied = request.headers['x-store-proxy-secret']
  const ip = request.headers['x-store-client-ip']
  if (
    typeof supplied !== 'string' ||
    !/^[a-f0-9]{64}$/.test(supplied) ||
    !timingSafeEqual(Buffer.from(supplied), Buffer.from(secret)) ||
    typeof ip !== 'string' ||
    !isIP(ip)
  ) {
    throw new ForbiddenException({ error: 'INVALID_PROXY' })
  }
  return ip
}
