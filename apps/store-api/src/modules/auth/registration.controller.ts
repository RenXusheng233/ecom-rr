import {
  BadRequestException,
  Body,
  Controller,
  Header,
  HttpCode,
  Post,
  ServiceUnavailableException,
} from '@nestjs/common'
import { registrationSchema } from '@repo/types/registration'
import { PrismaService } from '../../database/prisma.service'
import { hashPassword } from './password'

@Controller('auth')
export class RegistrationController {
  private inFlight = 0

  constructor(private readonly prisma: PrismaService) {}

  @Post('register')
  @HttpCode(202)
  @Header('Cache-Control', 'no-store')
  async register(@Body() body: unknown) {
    const input = registrationSchema.safeParse(body)
    if (!input.success) {
      throw new BadRequestException({ error: 'INVALID_REGISTRATION' })
    }

    // Bound concurrent memory-intensive password hashing per Store API process.
    if (this.inFlight >= 4) {
      throw new ServiceUnavailableException({ error: 'REGISTRATION_BUSY' })
    }
    this.inFlight++
    try {
      const { email, password } = input.data
      const passwordHash = await hashPassword(password)
      // A repeat request must never reset credentials or reveal account existence.
      await this.prisma.account.createMany({
        data: [{ email, passwordHash }],
        skipDuplicates: true,
      })
      return { status: 'accepted' }
    } catch {
      throw new ServiceUnavailableException({
        error: 'REGISTRATION_UNAVAILABLE',
      })
    } finally {
      this.inFlight--
    }
  }
}
