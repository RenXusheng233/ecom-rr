import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common'
import type { IncomingMessage } from 'node:http'
import { sessionContext } from './session-http'
import { SessionService } from './session.service'

export type LocalSessionRequest = IncomingMessage & {
  localSession: Awaited<ReturnType<SessionService['current']>>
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
