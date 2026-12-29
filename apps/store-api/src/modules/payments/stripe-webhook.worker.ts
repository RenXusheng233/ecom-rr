import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import type { StripeWebhookInboxEvent } from '../../generated/prisma/client'
import { StripeDisputeService } from './stripe-dispute.service'
import { StripeOrderConfirmationService } from './stripe-order-confirmation.service'
import { StripeRefundService } from './stripe-refund.service'
import {
  checkoutPaymentEvents,
  disputeEvents,
  overdueWebhookCutoff,
  refundEvents,
  supportedWebhookEvents,
} from './stripe-webhook-processing'

const POLL_INTERVAL_MS = 5_000

@Injectable()
export class StripeWebhookWorker implements OnModuleDestroy {
  private readonly logger = new Logger(StripeWebhookWorker.name)
  private readonly shutdown = new AbortController()
  private timer?: NodeJS.Timeout
  private running?: Promise<void>

  constructor(
    private readonly prisma: PrismaService,
    private readonly confirmation: StripeOrderConfirmationService,
    private readonly refunds: StripeRefundService,
    private readonly disputes: StripeDisputeService,
  ) {}

  start() {
    if (!this.timer) {
      this.timer = setInterval(() => this.poll(), POLL_INTERVAL_MS)
      this.poll()
    }
    return this.running
  }

  async onModuleDestroy() {
    clearInterval(this.timer)
    this.shutdown.abort()
    await this.running
  }

  private poll() {
    this.running ??= this.processPending()
      .catch(() =>
        this.logger.error('Could not process the Stripe webhook inbox'),
      )
      .finally(() => {
        this.running = undefined
      })
  }

  private async dispatch(event: StripeWebhookInboxEvent) {
    if (checkoutPaymentEvents.includes(event.eventType))
      await this.confirmation.processEvent(event)
    else if (refundEvents.includes(event.eventType))
      await this.refunds.processEvent(event)
    else if (disputeEvents.includes(event.eventType))
      await this.disputes.processEvent(event)
  }

  async processById(id: string): Promise<Date | null> {
    const event = await this.prisma.stripeWebhookInboxEvent.findUniqueOrThrow({
      where: { id },
    })
    if (
      event.status !== 'PENDING' ||
      !supportedWebhookEvents.includes(event.eventType)
    )
      return null
    if (event.nextAttemptAt.getTime() > Date.now()) return event.nextAttemptAt
    await this.dispatch(event)
    const current = await this.prisma.stripeWebhookInboxEvent.findUniqueOrThrow(
      {
        where: { id },
        select: { status: true, nextAttemptAt: true },
      },
    )
    return current.status === 'PENDING' ? current.nextAttemptAt : null
  }

  private dueEvents(before: Date, take: number) {
    return this.prisma.stripeWebhookInboxEvent.findMany({
      where: {
        status: 'PENDING',
        eventType: { in: supportedWebhookEvents },
        nextAttemptAt: { lte: before },
      },
      orderBy: [{ nextAttemptAt: 'asc' }, { receivedAt: 'asc' }, { id: 'asc' }],
      take,
    })
  }

  // Keep recovery independent of queue availability. Give normal deliveries
  // a minute to finish and bound the concurrent Stripe work per invocation.
  async recoverOverdue() {
    const events = await this.dueEvents(overdueWebhookCutoff(new Date()), 3)
    const results = await Promise.allSettled(
      events.map((event) => this.dispatch(event)),
    )
    if (results.some((result) => result.status === 'rejected'))
      throw new Error('Stripe recovery failed')
    return events.length
  }

  private async processPending() {
    const events = await this.dueEvents(new Date(), 20)
    for (const event of events) {
      if (this.shutdown.signal.aborted) break
      await this.dispatch(event)
    }
  }
}
