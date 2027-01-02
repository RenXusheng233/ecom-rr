import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Header,
  HttpCode,
  Post,
  Req,
} from '@nestjs/common'
import type { IncomingMessage } from 'node:http'
import { registrationSchema } from '@repo/types/registration'
import type { Prisma } from '../../generated/prisma/client'
import { hashPassword } from './password'
import { issueRecoveryCode } from './recovery-code'
import { RegistrationLimiter } from './registration-limiter'
import { sessionContext } from './session-http'

@Controller('auth')
export class RegistrationController {
  constructor(private readonly limiter: RegistrationLimiter) {}

  @Post('register')
  @HttpCode(202)
  @Header('Cache-Control', 'no-store')
  register(@Req() req: IncomingMessage, @Body() body: unknown) {
    const ip =
      process.env.VERCEL === '1'
        ? sessionContext(req, 'STOREFRONT').clientIp
        : (req.socket.remoteAddress ?? 'unknown')
    return this.limiter.run(ip, () => this.prepareAccount(body))
  }

  private async prepareAccount(body: unknown) {
    const input = registrationSchema.safeParse(body)
    if (!input.success) {
      throw new BadRequestException({ error: 'INVALID_REGISTRATION' })
    }

    const issued = issueRecoveryCode()
    const { username, password } = input.data
    const passwordHash = await hashPassword(password)
    return async (tx: Prisma.TransactionClient) => {
      // Let the unique index decide concurrent claims without touching the existing account.
      const result = await tx.account.createMany({
        data: [{ username, passwordHash, ...issued.data }],
        skipDuplicates: true,
      })
      if (result.count !== 1) {
        throw new ConflictException({ error: 'USERNAME_UNAVAILABLE' })
      }
      return { status: 'accepted', recoveryCode: issued.recoveryCode }
    }
  }
}
