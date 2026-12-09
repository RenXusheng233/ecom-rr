import { createClerkClient } from '@clerk/backend'
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common'
import { getAdminOrigin } from '../../config/admin-origin'

@Injectable()
export class CatalogAdminGuard implements CanActivate {
  private readonly origin = getAdminOrigin()
  private readonly publishableKey = process.env.CLERK_PUBLISHABLE_KEY
  private readonly secretKey = process.env.CLERK_SECRET_KEY
  private readonly jwtKey = process.env.CLERK_JWT_KEY
  private readonly clerk = createClerkClient({
    publishableKey: this.publishableKey,
    secretKey: this.secretKey,
  })

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { authorization } = context.switchToHttp().getRequest<{
      headers: { authorization?: string }
    }>().headers
    const token = authorization?.match(/^Bearer +(\S+)$/i)?.[1]
    if (!token) {
      throw new UnauthorizedException({ error: 'You are not logged in' })
    }
    if (!this.publishableKey || !this.secretKey) {
      throw new ServiceUnavailableException({
        error: 'Admin authentication is not configured',
      })
    }

    const request = new Request(this.origin, {
      headers: { authorization: `Bearer ${token}` },
    })
    const state = await this.clerk.authenticateRequest(request, {
      acceptsToken: 'session_token',
      authorizedParties: [this.origin],
      jwtKey: this.jwtKey,
    })
    const auth = state.toAuth()
    if (!auth?.isAuthenticated || auth.sessionClaims.azp !== this.origin) {
      throw new UnauthorizedException({ error: 'You are not logged in' })
    }

    const claims = auth.sessionClaims as { metadata?: { role?: string } }
    if (claims.metadata?.role !== 'admin') {
      throw new ForbiddenException({ error: 'Unauthorized' })
    }
    return true
  }
}
