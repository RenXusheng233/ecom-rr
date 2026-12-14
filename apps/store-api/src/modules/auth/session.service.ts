import { Injectable, UnauthorizedException } from '@nestjs/common'
import { createHash, randomBytes } from 'node:crypto'
import { registrationSchema } from '@repo/types/registration'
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
  if (context.scope === 'ADMIN' && account.role !== 'ADMIN') return false
  return (
    account.emailVerifiedAt !== null ||
    (context.localDevelopment && account.role === 'CUSTOMER')
  )
}

function publicSession(sessionId: string, account: Account) {
  return {
    sessionId,
    account: {
      id: account.id,
      email: account.email,
      role: account.role,
      emailVerified: account.emailVerifiedAt !== null,
    },
  }
}

function invalidLogin(): never {
  throw new UnauthorizedException({ error: 'INVALID_CREDENTIALS' })
}

@Injectable()
export class SessionService {
  private readonly limiter = new LoginLimiter()

  constructor(private readonly prisma: PrismaService) {}

  async login(context: SessionContext, body: unknown, ip: string) {
    const input = registrationSchema.safeParse(body)
    if (!input.success) invalidLogin()
    const { email, password } = input.data
    return this.limiter.run(email, ip, async () => {
      const account = await this.prisma.account.findUnique({ where: { email } })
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
          current.email !== email ||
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

  async current(context: SessionContext) {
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
    if (!row || !eligible(row.account, context))
      throw new UnauthorizedException({ error: 'INVALID_SESSION' })
    return publicSession(row.id, row.account)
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
