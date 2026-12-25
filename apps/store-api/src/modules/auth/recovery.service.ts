import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common'
import {
  passwordResetSchema,
  regenerateRecoveryCodeSchema,
} from '@repo/types/registration'
import { PrismaService } from '../../database/prisma.service'
import { LoginLimiter } from './login-limiter'
import { hashPassword, verifyPassword } from './password'
import { issueRecoveryCode, matchesRecoveryCode } from './recovery-code'

function invalidRecovery(): never {
  throw new UnauthorizedException({ error: 'INVALID_RECOVERY' })
}

@Injectable()
export class RecoveryService {
  // Public reset attempts must not exhaust the customer's normal sign-in allowance.
  private readonly resets = new LoginLimiter('RECOVERY_RATE_LIMITED')

  constructor(
    private readonly prisma: PrismaService,
    private readonly logins: LoginLimiter,
  ) {}

  async regenerate(
    accountId: string,
    sessionId: string,
    body: unknown,
    ip: string,
  ) {
    this.logins.checkIp(ip)
    const input = regenerateRecoveryCodeSchema.safeParse(body)
    if (!input.success)
      throw new BadRequestException({ error: 'INVALID_RECOVERY_REQUEST' })
    const account = await this.prisma.account.findUnique({
      where: { id: accountId },
    })
    if (!account || account.disabledAt || account.role !== 'CUSTOMER') {
      throw new ForbiddenException({ error: 'CUSTOMER_REQUIRED' })
    }
    return this.logins.run(account.username, async () => {
      if (
        !(await verifyPassword(
          input.data.currentPassword,
          account.passwordHash,
        ))
      ) {
        throw new UnauthorizedException({ error: 'INVALID_CREDENTIALS' })
      }
      const issued = issueRecoveryCode()
      await this.prisma.$transaction(async (tx) => {
        const changed = await tx.account.updateMany({
          where: {
            id: accountId,
            role: 'CUSTOMER',
            disabledAt: null,
            passwordHash: account.passwordHash,
            recoveryCodeHash: account.recoveryCodeHash,
          },
          data: issued.data,
        })
        if (changed.count !== 1) invalidRecovery()
        // Lock after the account, in the same order as changes to the password or role.
        const [session] = await tx.$queryRaw<{ expiresAt: Date }[]>`
          SELECT "expiresAt" FROM "AuthSession"
          WHERE id = ${sessionId}::uuid AND "accountId" = ${accountId}
            AND scope = 'STOREFRONT' AND "revokedAt" IS NULL
          FOR UPDATE
        `
        if (!session || session.expiresAt <= new Date()) {
          throw new UnauthorizedException({ error: 'INVALID_SESSION' })
        }
      })
      return { recoveryCode: issued.recoveryCode }
    })
  }

  async reset(body: unknown, ip: string) {
    this.resets.checkIp(ip)
    const input = passwordResetSchema.safeParse(body)
    if (!input.success)
      throw new BadRequestException({ error: 'INVALID_RECOVERY_REQUEST' })
    const { username, recoveryCode, newPassword } = input.data
    return this.resets.run(username, async () => {
      const account = await this.prisma.account.findUnique({
        where: { username },
      })
      if (
        !account?.passwordHash ||
        account.role !== 'CUSTOMER' ||
        account.disabledAt ||
        !matchesRecoveryCode(recoveryCode, account.recoveryCodeHash)
      )
        invalidRecovery()

      const passwordHash = await hashPassword(newPassword)
      const issued = issueRecoveryCode()
      await this.prisma.$transaction(async (tx) => {
        // Consume the exact digest we checked. Only one competing reset can match it.
        const changed = await tx.account.updateMany({
          where: {
            id: account.id,
            username,
            role: 'CUSTOMER',
            disabledAt: null,
            passwordHash: account.passwordHash,
            recoveryCodeHash: account.recoveryCodeHash,
          },
          data: { passwordHash, ...issued.data },
        })
        if (changed.count !== 1) invalidRecovery()
        await tx.authSession.updateMany({
          where: { accountId: account.id, revokedAt: null },
          data: { revokedAt: new Date() },
        })
      })
      return { recoveryCode: issued.recoveryCode }
    })
  }
}
