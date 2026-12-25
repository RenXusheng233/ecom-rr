import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Header,
  HttpCode,
  Post,
  Req,
  ServiceUnavailableException,
} from '@nestjs/common'
import type { IncomingMessage } from 'node:http'
import { registrationSchema } from '@repo/types/registration'
import { PrismaService } from '../../database/prisma.service'
import { hashPassword } from './password'
import { issueRecoveryCode } from './recovery-code'
import { RegistrationLimiter } from './registration-limiter'
import { sessionContext } from './session-http'

@Controller('auth')
export class RegistrationController {
  private readonly limiter = new RegistrationLimiter()

  constructor(private readonly prisma: PrismaService) {}

  @Post('register')
  @HttpCode(202)
  @Header('Cache-Control', 'no-store')
  register(@Req() req: IncomingMessage, @Body() body: unknown) {
    const ip =
      process.env.VERCEL === '1'
        ? sessionContext(req, 'STOREFRONT').clientIp
        : (req.socket.remoteAddress ?? 'unknown')
    return this.limiter.run(ip, () => this.createAccount(body))
  }

  private async createAccount(body: unknown) {
    const input = registrationSchema.safeParse(body)
    if (!input.success) {
      throw new BadRequestException({ error: 'INVALID_REGISTRATION' })
    }

    const issued = issueRecoveryCode()
    let created: boolean
    try {
      const { username, password } = input.data
      const passwordHash = await hashPassword(password)
      // Let the unique index decide concurrent claims without touching the existing account.
      const result = await this.prisma.account.createMany({
        data: [{ username, passwordHash, ...issued.data }],
        skipDuplicates: true,
      })
      created = result.count === 1
    } catch {
      throw new ServiceUnavailableException({
        error: 'REGISTRATION_UNAVAILABLE',
      })
    }
    if (!created) {
      throw new ConflictException({ error: 'USERNAME_UNAVAILABLE' })
    }
    return { status: 'accepted', recoveryCode: issued.recoveryCode }
  }
}
