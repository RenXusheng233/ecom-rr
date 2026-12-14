import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common'
import type { IncomingMessage } from 'node:http'
import { sessionContext } from './session-http'
import { SessionService } from './session.service'
import type { StorefrontRequest } from './storefront-session.guard'

export type LocalSessionRequest = IncomingMessage & {
  localSession: Awaited<ReturnType<SessionService['current']>>
}

@Injectable()
export class LocalStorefrontGuard implements CanActivate {
  constructor(private readonly sessions: SessionService) {}

  async canActivate(context: ExecutionContext) {
    const request = context
      .switchToHttp()
      .getRequest<LocalSessionRequest & StorefrontRequest>()
    request.localSession = await this.sessions.current(
      sessionContext(request, 'STOREFRONT'),
    )
    request.storeUserId = request.localSession.account.id
    return true
  }
}

@Injectable()
export class LocalAdminGuard implements CanActivate {
  constructor(private readonly sessions: SessionService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<LocalSessionRequest>()
    request.localSession = await this.sessions.current(
      sessionContext(request, 'ADMIN'),
    )
    return true
  }
}
