import {
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common'
import type { LocalSessionRequest } from './local-session.guard'
import { sessionContext } from './session-http'
import { SessionService } from './session.service'

export type StorefrontRequest = LocalSessionRequest & {
  storeUserId: string
  clientIp: string
}

@Injectable()
export class StorefrontSessionGuard implements CanActivate {
  constructor(private readonly sessions: SessionService) {}
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<StorefrontRequest>()
    const sessionRequest = sessionContext(request, 'STOREFRONT')
    const session = await this.sessions.current(sessionRequest)
    request.clientIp = sessionRequest.clientIp
    // A tab can still display a previous account after another tab replaces the cookie.
    const expected = request.headers['x-store-session-id']
    if (expected !== undefined && expected !== session.sessionId) {
      throw new UnauthorizedException({ error: 'INVALID_SESSION' })
    }
    request.localSession = session
    request.storeUserId = session.account.id
    return true
  }
}
