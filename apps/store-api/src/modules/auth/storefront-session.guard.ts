import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common'
import { getStorefrontOrigin } from '../../config/storefront-origin'
import { ClerkSessionService } from './clerk-session.service'

export type StorefrontRequest = {
  headers: { authorization?: string }
  storeUserId: string
}

@Injectable()
export class StorefrontSessionGuard implements CanActivate {
  constructor(private readonly sessions: ClerkSessionService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<StorefrontRequest>()
    const auth = await this.sessions.authenticate(
      request.headers.authorization,
      getStorefrontOrigin(),
    )
    request.storeUserId = auth.userId
    return true
  }
}
