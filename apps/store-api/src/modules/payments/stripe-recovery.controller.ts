import {
  Controller,
  ForbiddenException,
  Headers,
  HttpCode,
  NotFoundException,
  Post,
} from '@nestjs/common'
import { timingSafeEqual } from 'node:crypto'
import { StripeWebhookWorker } from './stripe-webhook.worker'

@Controller('internal/stripe')
export class StripeRecoveryController {
  constructor(private readonly worker: StripeWebhookWorker) {}

  @Post('recover')
  @HttpCode(200)
  async recover(@Headers('authorization') authorization?: string) {
    if (process.env.VERCEL !== '1') throw new NotFoundException()
    const secret = process.env.CRON_SECRET
    const supplied = Buffer.from(authorization ?? '')
    const expected = Buffer.from('Bearer ' + secret)
    if (
      !secret ||
      secret.length < 16 ||
      supplied.length !== expected.length ||
      !timingSafeEqual(supplied, expected)
    )
      throw new ForbiddenException()
    return { checked: await this.worker.recoverOverdue() }
  }
}
