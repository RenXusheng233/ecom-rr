import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import type { StripeWebhookInboxEvent } from '../../generated/prisma/client'
import {
  disputeEvents,
  missingStripeDisputeReason,
} from './stripe-webhook-processing'

@Injectable()
export class StripeWebhookInboxService {
  constructor(private readonly prisma: PrismaService) {}

  async pending(id: string) {
    const event = await this.prisma.stripeWebhookInboxEvent.findUnique({
      where: { id },
      select: { status: true },
    })
    return event?.status === 'PENDING'
  }

  async record(
    event: Pick<
      StripeWebhookInboxEvent,
      | 'id'
      | 'eventType'
      | 'stripeSessionId'
      | 'stripeRefundId'
      | 'stripeDisputeId'
      | 'stripeCreatedAt'
    >,
  ) {
    const { count } = await this.prisma.stripeWebhookInboxEvent.createMany({
      data: event,
      skipDuplicates: true,
    })
    if (
      count ||
      !event.stripeDisputeId ||
      !disputeEvents.includes(event.eventType)
    )
      return

    // An earlier version could record the event before it stored dispute IDs.
    await this.prisma.stripeWebhookInboxEvent.updateMany({
      where: {
        id: event.id,
        eventType: event.eventType,
        stripeCreatedAt: event.stripeCreatedAt,
        stripeDisputeId: null,
        OR: [
          { status: 'PENDING' },
          { status: 'NEEDS_REVIEW', lastError: missingStripeDisputeReason },
        ],
      },
      data: {
        stripeDisputeId: event.stripeDisputeId,
        status: 'PENDING',
        attemptCount: 0,
        nextAttemptAt: new Date(),
        processedAt: null,
        lastError: null,
      },
    })
  }
}
