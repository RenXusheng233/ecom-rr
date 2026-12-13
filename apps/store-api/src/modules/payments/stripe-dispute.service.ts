import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import {
  StripeDisputeStatus,
  type Prisma,
  type StripeWebhookInboxEvent,
} from '../../generated/prisma/client'
import {
  StripeCheckoutGateway,
  type StripeDisputeSnapshot,
} from '../checkout/stripe-checkout.gateway'
import {
  canProcessWebhook,
  disputeEvents,
  finishWebhookEvent,
  isMissingStripeResource,
  lockOrderForWebhook,
  lockPendingWebhookEvent,
  markWebhookForReview,
  missingStripeDisputeReason,
  orderLinkRetryLimit,
  retryWebhookEvent,
} from './stripe-webhook-processing'

@Injectable()
export class StripeDisputeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stripe: StripeCheckoutGateway,
  ) {}

  async processEvent(event: StripeWebhookInboxEvent) {
    if (!canProcessWebhook(event, disputeEvents)) return

    const disputeId = event.stripeDisputeId
    if (!disputeId) {
      return markWebhookForReview(
        this.prisma,
        event,
        missingStripeDisputeReason,
      )
    }

    let revision: number | undefined
    try {
      const existing = await this.prisma.stripeDispute.findUnique({
        where: { id: disputeId },
        select: { revision: true },
      })
      revision = existing?.revision
    } catch {
      return retryWebhookEvent(this.prisma, event, 'DISPUTE_TRANSACTION_FAILED')
    }

    let sandboxAccountId: string
    try {
      sandboxAccountId = await this.stripe.getSandboxAccountId()
    } catch {
      return retryWebhookEvent(
        this.prisma,
        event,
        'STRIPE_ACCOUNT_LOOKUP_FAILED',
      )
    }

    let dispute: StripeDisputeSnapshot
    try {
      dispute = await this.stripe.retrieveDispute(disputeId)
    } catch (error) {
      if (isMissingStripeResource(error)) {
        return markWebhookForReview(
          this.prisma,
          event,
          'STRIPE_DISPUTE_NOT_FOUND',
        )
      }
      return retryWebhookEvent(
        this.prisma,
        event,
        'STRIPE_DISPUTE_LOOKUP_FAILED',
      )
    }

    let retryReason: string | void
    try {
      retryReason = await this.prisma.$transaction(
        (tx) =>
          this.syncDispute(tx, event, dispute, sandboxAccountId, revision),
        { isolationLevel: 'ReadCommitted' },
      )
    } catch {
      retryReason = 'DISPUTE_TRANSACTION_FAILED'
    }
    if (retryReason) await retryWebhookEvent(this.prisma, event, retryReason)
  }

  private async syncDispute(
    tx: Prisma.TransactionClient,
    event: StripeWebhookInboxEvent,
    dispute: StripeDisputeSnapshot,
    sandboxAccountId: string,
    revision: number | undefined,
  ) {
    if (!(await lockPendingWebhookEvent(tx, event))) return

    const stripeCreatedAt = new Date(dispute.created * 1000)
    if (
      dispute.id !== event.stripeDisputeId ||
      dispute.livemode !== false ||
      !Number.isInteger(dispute.created) ||
      !Number.isFinite(stripeCreatedAt.getTime())
    ) {
      return finishWebhookEvent(tx, event.id, 'INVALID_STRIPE_DISPUTE')
    }
    if (!dispute.stripePaymentIntentId) {
      return finishWebhookEvent(tx, event.id, 'DISPUTE_PAYMENT_INTENT_MISSING')
    }
    if (!Object.hasOwn(StripeDisputeStatus, dispute.status)) {
      return finishWebhookEvent(
        tx,
        event.id,
        'STRIPE_DISPUTE_STATUS_UNSUPPORTED',
      )
    }

    const attempt = await tx.checkoutAttempt.findUnique({
      where: { stripePaymentIntentId: dispute.stripePaymentIntentId },
      select: { stripeAccountId: true, order: { select: { id: true } } },
    })
    const orderId = attempt?.order?.id
    if (!orderId) {
      if (event.attemptCount < orderLinkRetryLimit)
        return 'DISPUTE_ORDER_NOT_LINKED'
      return finishWebhookEvent(tx, event.id, 'DISPUTE_ORDER_NOT_LINKED')
    }
    if (attempt.stripeAccountId !== sandboxAccountId) {
      return finishWebhookEvent(tx, event.id, 'DISPUTE_ORDER_MISMATCH')
    }

    await lockOrderForWebhook(tx, orderId)
    const existing = await tx.stripeDispute.findUnique({
      where: { id: dispute.id },
      select: { orderId: true, revision: true },
    })
    if (existing && existing.orderId !== orderId) {
      return finishWebhookEvent(tx, event.id, 'DISPUTE_ORDER_MISMATCH')
    }
    // If a concurrent update landed during the Stripe lookup, fetch again.
    if (existing?.revision !== revision) return 'DISPUTE_STATE_CHANGED'

    const status = dispute.status as StripeDisputeStatus
    await tx.stripeDispute.upsert({
      where: { id: dispute.id },
      create: { id: dispute.id, orderId, status, stripeCreatedAt },
      update: { status, revision: { increment: 1 } },
    })
    await finishWebhookEvent(tx, event.id)
  }
}
