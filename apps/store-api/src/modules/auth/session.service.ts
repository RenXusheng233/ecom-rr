import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common'
import { createHash, randomBytes } from 'node:crypto'
import {
  passwordChangeSchema,
  registrationSchema,
} from '@repo/types/registration'
import { PrismaService } from '../../database/prisma.service'
import type { Account, SessionScope } from '../../generated/prisma/client'
import { LoginLimiter } from './login-limiter'
import { hashPassword, verifyPassword } from './password'

export type SessionContext = {
  scope: SessionScope
  localDevelopment: boolean
  token?: string
}

function tokenHash(token: string) {
  return createHash('sha256').update(token).digest()
}

function eligible(account: Account, context: SessionContext) {
  if (account.disabledAt || !account.passwordHash) return false
  // CLI-created admins can have no email. Keep unverified legacy admins blocked.
  if (account.role === 'ADMIN' && account.email && !account.emailVerifiedAt)
    return false
  return context.scope === 'STOREFRONT' || account.role === 'ADMIN'
}

function publicSession(sessionId: string, account: Account) {
  return {
    sessionId,
    account: {
      id: account.id,
      username: account.username,
      role: account.role,
    },
  }
}

function invalidLogin(): never {
  throw new UnauthorizedException({ error: 'INVALID_CREDENTIALS' })
}

function invalidSession(): never {
  throw new UnauthorizedException({ error: 'INVALID_SESSION' })
}

@Injectable()
export class SessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly limiter: LoginLimiter,
  ) {}

  async login(context: SessionContext, body: unknown, ip: string) {
    await this.limiter.checkIp(ip)
    const input = registrationSchema.safeParse(body)
    if (!input.success) invalidLogin()
    const { username, password } = input.data
    return this.limiter.run(username, async () => {
      const account = await this.prisma.account.findUnique({
        where: { username },
      })
      if (!account?.passwordHash) {
        // Keep the cost of an unknown account comparable to a bad password.
        await hashPassword(password)
        invalidLogin()
      }
      if (
        !(await verifyPassword(password, account.passwordHash)) ||
        !eligible(account, context)
      )
        invalidLogin()

      const token = randomBytes(32).toString('base64url')
      const maxAge = context.scope === 'ADMIN' ? 8 * 3600 : 7 * 86400
      const session = await this.prisma.$transaction(async (tx) => {
        // Recheck after hashing, serialized with account changes and CLI revocation.
        const [current] = await tx.$queryRaw<Account[]>`
          SELECT * FROM "Account" WHERE id = ${account.id} FOR UPDATE
        `
        if (
          !current ||
          current.username !== username ||
          current.passwordHash !== account.passwordHash ||
          current.role !== account.role ||
          !eligible(current, context)
        )
          invalidLogin()

        if (context.token) {
          await tx.authSession.updateMany({
            where: {
              tokenHash: tokenHash(context.token),
              scope: context.scope,
              revokedAt: null,
            },
            data: { revokedAt: new Date() },
          })
        }
        const row = await tx.authSession.create({
          data: {
            accountId: current.id,
            scope: context.scope,
            tokenHash: tokenHash(token),
            expiresAt: new Date(Date.now() + maxAge * 1000),
          },
          select: { id: true },
        })
        return publicSession(row.id, current)
      })
      return { token, maxAge, session }
    })
  }

  private async activeSession(context: SessionContext) {
    const row =
      context.token &&
      (await this.prisma.authSession.findUnique({
        where: {
          tokenHash: tokenHash(context.token),
          scope: context.scope,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: { id: true, account: true },
      }))
    if (!row || !eligible(row.account, context)) invalidSession()
    return row
  }

  async current(context: SessionContext) {
    const row = await this.activeSession(context)
    return publicSession(row.id, row.account)
  }

  async changePassword(context: SessionContext, body: unknown, ip: string) {
    await this.limiter.checkIp(ip)
    const { id, account } = await this.activeSession(context)
    if (account.role === 'ADMIN' && context.scope !== 'ADMIN') {
      throw new ForbiddenException({ error: 'ADMIN_SESSION_REQUIRED' })
    }
    const input = passwordChangeSchema.safeParse(body)
    if (!input.success) {
      throw new BadRequestException({ error: 'INVALID_PASSWORD_CHANGE' })
    }
    const { currentPassword, newPassword } = input.data
    await this.limiter.run(account.username, async () => {
      if (!(await verifyPassword(currentPassword, account.passwordHash)))
        invalidLogin()
      const passwordHash = await hashPassword(newPassword)

      await this.prisma.$transaction(async (tx) => {
        // Write the account first, in the same lock order as login and role changes.
        const changed = await tx.account.updateMany({
          where: {
            id: account.id,
            passwordHash: account.passwordHash,
            role: account.role,
            disabledAt: null,
            email: account.email,
            emailVerifiedAt: account.emailVerifiedAt,
          },
          data: { passwordHash },
        })
        if (changed.count !== 1) invalidSession()

        // Roll back the password if this session ended while hashing or waiting.
        const revokedAt = new Date()
        const active = await tx.authSession.updateMany({
          where: {
            id,
            accountId: account.id,
            scope: context.scope,
            revokedAt: null,
            expiresAt: { gt: revokedAt },
          },
          data: { revokedAt },
        })
        if (active.count !== 1) invalidSession()
        await tx.authSession.updateMany({
          where: { accountId: account.id, revokedAt: null },
          data: { revokedAt },
        })
      })
    })
  }

  async logout(context: SessionContext) {
    if (!context.token) return
    await this.prisma.authSession.updateMany({
      where: {
        tokenHash: tokenHash(context.token),
        scope: context.scope,
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    })
  }
}
