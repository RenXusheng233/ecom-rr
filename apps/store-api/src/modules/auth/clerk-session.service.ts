import { createClerkClient } from '@clerk/backend'
import {
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common'

@Injectable()
export class ClerkSessionService {
  private readonly publishableKey = process.env.CLERK_PUBLISHABLE_KEY
  private readonly secretKey = process.env.CLERK_SECRET_KEY
  private readonly jwtKey = process.env.CLERK_JWT_KEY
  private readonly clerk = createClerkClient({
    publishableKey: this.publishableKey,
    secretKey: this.secretKey,
  })

  async authenticate(
    authorization: string | undefined,
    origin: string | null,
  ): Promise<{ userId: string; metadata: unknown }> {
    const token = authorization?.match(/^Bearer +(\S+)$/i)?.[1]
    if (!token)
      throw new UnauthorizedException({ error: 'You are not logged in' })
    if (!this.publishableKey || !this.secretKey || !origin) {
      throw new ServiceUnavailableException({
        error: 'Store authentication is not configured',
      })
    }
    const request = new Request(origin, {
      headers: { authorization: `Bearer ${token}` },
    })
    const state = await this.clerk.authenticateRequest(request, {
      acceptsToken: 'session_token',
      authorizedParties: [origin],
      jwtKey: this.jwtKey,
    })
    const auth = state.toAuth()
    if (
      !auth?.isAuthenticated ||
      !auth.userId ||
      auth.sessionClaims.azp !== origin
    ) {
      throw new UnauthorizedException({ error: 'You are not logged in' })
    }
    return { userId: auth.userId, metadata: auth.sessionClaims.metadata }
  }
}
