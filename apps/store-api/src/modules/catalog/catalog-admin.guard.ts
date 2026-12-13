import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common'
import { getAdminOrigin } from '../../config/admin-origin'
import { ClerkSessionService } from '../auth/clerk-session.service'

@Injectable()
export class CatalogAdminGuard implements CanActivate {
  constructor(private readonly sessions: ClerkSessionService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { authorization } = context.switchToHttp().getRequest<{
      headers: { authorization?: string }
    }>().headers
    const { metadata } = await this.sessions.authenticate(
      authorization,
      getAdminOrigin(),
    )

    if ((metadata as { role?: string } | undefined)?.role !== 'admin') {
      throw new ForbiddenException({ error: 'Unauthorized' })
    }
    return true
  }
}
