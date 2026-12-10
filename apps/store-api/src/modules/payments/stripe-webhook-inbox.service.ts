import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import type { StripeWebhookInboxEvent } from '../../generated/prisma/client'

@Injectable()
export class StripeWebhookInboxService {
  constructor(private readonly prisma: PrismaService) {}

  async record(event: Omit<StripeWebhookInboxEvent, 'receivedAt'>) {
    await this.prisma.stripeWebhookInboxEvent.createMany({
      data: event,
      skipDuplicates: true,
    })
  }
}
