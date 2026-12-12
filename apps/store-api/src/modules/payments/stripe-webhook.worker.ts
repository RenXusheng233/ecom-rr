import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import { StripeDisputeService } from './stripe-dispute.service'
import { StripeOrderConfirmationService } from './stripe-order-confirmation.service'
import { StripeRefundService } from './stripe-refund.service'
import {
  checkoutPaymentEvents,
  disputeEvents,
  refundEvents,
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

  private async processPending() {
    const processors = [
      { eventTypes: checkoutPaymentEvents, service: this.confirmation },
      { eventTypes: refundEvents, service: this.refunds },
      { eventTypes: disputeEvents, service: this.disputes },
    ]
    const events = await this.prisma.stripeWebhookInboxEvent.findMany({
      where: {
        status: 'PENDING',
        eventType: { in: processors.flatMap(({ eventTypes }) => eventTypes) },
        nextAttemptAt: { lte: new Date() },
      },
      orderBy: [{ nextAttemptAt: 'asc' }, { receivedAt: 'asc' }, { id: 'asc' }],
      take: 20,
    })
    for (const event of events) {
      if (this.shutdown.signal.aborted) break
      const processor = processors.find(({ eventTypes }) =>
        eventTypes.includes(event.eventType),
      )
      await processor?.service.processEvent(event)
    }
  }
}
