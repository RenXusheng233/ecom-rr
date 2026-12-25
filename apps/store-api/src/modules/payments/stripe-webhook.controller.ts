import {
  BadRequestException,
  Controller,
  Headers,
  HttpCode,
  Logger,
  Post,
  RawBody,
  ServiceUnavailableException,
} from '@nestjs/common'
import Stripe from 'stripe'
import { StripeWebhookInboxService } from './stripe-webhook-inbox.service'
import { StripeEventQueue } from './stripe-event-queue'
import {
  disputeEvents,
  refundEvents,
  supportedWebhookEvents,
} from './stripe-webhook-processing'

@Controller('webhooks')
export class StripeWebhookController {
  private readonly logger = new Logger(StripeWebhookController.name)

  constructor(
    private readonly inbox: StripeWebhookInboxService,
    private readonly queue: StripeEventQueue,
  ) {}

  @Post('stripe')
  @HttpCode(200)
  async receive(
    @RawBody() body: Buffer | undefined,
    @Headers('stripe-signature') signature?: string,
  ) {
    if (!body?.length || !signature) {
      throw new BadRequestException({
        error: { code: 'INVALID_WEBHOOK_SIGNATURE' },
      })
    }
    const secret = process.env.STRIPE_WEBHOOK_SECRET
    if (!secret || !/^whsec_\S+$/.test(secret)) {
      throw new ServiceUnavailableException({
        error: { code: 'WEBHOOK_NOT_CONFIGURED' },
      })
    }

    let event: Stripe.Event
    try {
      event = Stripe.webhooks.constructEvent(body, signature, secret)
    } catch {
      throw new BadRequestException({
        error: { code: 'INVALID_WEBHOOK_SIGNATURE' },
      })
    }

    const stripeCreatedAt = new Date(event?.created * 1000)
    if (
      event?.object !== 'event' ||
      typeof event.id !== 'string' ||
      !event.id ||
      typeof event.type !== 'string' ||
      !event.type ||
      !Number.isInteger(event.created) ||
      !Number.isFinite(stripeCreatedAt.getTime()) ||
      event.livemode !== false
    ) {
      throw new BadRequestException({
        error: { code: 'INVALID_WEBHOOK_EVENT' },
      })
    }

    const object = event.data?.object
    const stripeSessionId =
      object?.object === 'checkout.session' &&
      typeof object.id === 'string' &&
      object.id
        ? object.id
        : null
    const stripeRefundId =
      object?.object === 'refund' && typeof object.id === 'string' && object.id
        ? object.id
        : null
    const stripeDisputeId =
      object?.object === 'dispute' && typeof object.id === 'string' && object.id
        ? object.id
        : null
    if (
      (event.type.startsWith('checkout.session.') && !stripeSessionId) ||
      (refundEvents.includes(event.type) && !stripeRefundId) ||
      (disputeEvents.includes(event.type) && !stripeDisputeId)
    ) {
      throw new BadRequestException({
        error: { code: 'INVALID_WEBHOOK_EVENT' },
      })
    }

    try {
      await this.inbox.record({
        id: event.id,
        eventType: event.type,
        stripeSessionId,
        stripeRefundId,
        stripeDisputeId,
        stripeCreatedAt,
      })
    } catch {
      this.logger.error('Could not persist a verified Stripe webhook')
      throw new ServiceUnavailableException({
        error: { code: 'WEBHOOK_PERSISTENCE_FAILED' },
      })
    }

    if (
      process.env.VERCEL === '1' &&
      supportedWebhookEvents.includes(event.type)
    ) {
      try {
        // A previous delivery may have committed the inbox row but failed to publish.
        if (await this.inbox.pending(event.id))
          await this.queue.publish(event.id)
      } catch {
        this.logger.error('Could not enqueue a persisted Stripe webhook')
        throw new ServiceUnavailableException({
          error: { code: 'WEBHOOK_QUEUE_UNAVAILABLE' },
        })
      }
    }
    return { received: true }
  }
}
