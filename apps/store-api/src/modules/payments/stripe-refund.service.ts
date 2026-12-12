import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import {
  StripeRefundStatus,
  type Prisma,
  type StripeWebhookInboxEvent,
} from '../../generated/prisma/client'
import {
  StripeCheckoutGateway,
  type StripeRefundSnapshot,
} from '../checkout/stripe-checkout.gateway'
import {
  canProcessWebhook,
  finishWebhookEvent,
  isMissingStripeResource,
  lockPendingWebhookEvent,
  markWebhookForReview,
  refundEvents,
  retryWebhookEvent,
} from './stripe-webhook-processing'

const orderLinkRetryLimit = 5

@Injectable()
export class StripeRefundService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stripe: StripeCheckoutGateway,
  ) {}

  async processEvent(event: StripeWebhookInboxEvent) {
    if (!canProcessWebhook(event, refundEvents)) return

    const refundId = event.stripeRefundId
    if (!refundId) {
      await markWebhookForReview(this.prisma, event, 'MISSING_STRIPE_REFUND')
      return
    }

    let revision: number | undefined
    try {
      revision = (
        await this.prisma.stripeRefund.findUnique({
          where: { id: refundId },
          select: { revision: true },
        })
      )?.revision
    } catch {
      await retryWebhookEvent(this.prisma, event, 'REFUND_TRANSACTION_FAILED')
      return
    }

    let sandboxAccountId: string
    let refund: StripeRefundSnapshot
    try {
      sandboxAccountId = await this.stripe.getSandboxAccountId()
      refund = await this.stripe.retrieveRefund(refundId)
    } catch (error) {
      if (isMissingStripeResource(error)) {
        await markWebhookForReview(
          this.prisma,
          event,
          'STRIPE_REFUND_NOT_FOUND',
        )
      } else {
        await retryWebhookEvent(
          this.prisma,
          event,
          'STRIPE_REFUND_LOOKUP_FAILED',
        )
      }
      return
    }

    let retryReason: string | undefined
    try {
      retryReason = await this.prisma.$transaction(
        (tx) => this.syncRefund(tx, event, refund, sandboxAccountId, revision),
        { isolationLevel: 'ReadCommitted' },
      )
    } catch {
      retryReason = 'REFUND_TRANSACTION_FAILED'
    }
    if (retryReason) await retryWebhookEvent(this.prisma, event, retryReason)
  }

  private async syncRefund(
    tx: Prisma.TransactionClient,
    event: StripeWebhookInboxEvent,
    refund: StripeRefundSnapshot,
    sandboxAccountId: string,
    revision: number | undefined,
  ) {
    if (!(await lockPendingWebhookEvent(tx, event))) return

    if (
      refund.id !== event.stripeRefundId ||
      !refund.stripePaymentIntentId ||
      !refund.status ||
      !Object.hasOwn(StripeRefundStatus, refund.status) ||
      !Number.isSafeInteger(refund.amount) ||
      refund.amount <= 0
    ) {
      await finishWebhookEvent(tx, event.id, 'INVALID_STRIPE_REFUND')
      return
    }

    const attempt = await tx.checkoutAttempt.findUnique({
      where: { stripePaymentIntentId: refund.stripePaymentIntentId },
      select: {
        stripeAccountId: true,
        order: { select: { id: true, amountTotal: true, currency: true } },
      },
    })
    const order = attempt?.order
    if (!order) {
      if (event.attemptCount < orderLinkRetryLimit)
        return 'REFUND_ORDER_NOT_LINKED'
      await finishWebhookEvent(tx, event.id, 'REFUND_ORDER_NOT_LINKED')
      return
    }

    const amount = BigInt(refund.amount)
    if (
      attempt.stripeAccountId !== sandboxAccountId ||
      refund.currency !== order.currency ||
      amount > order.amountTotal
    ) {
      await finishWebhookEvent(tx, event.id, 'REFUND_ORDER_MISMATCH')
      return
    }

    // Serialize refunds of the same order, including the successful total check.
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${order.id}::uuid FOR UPDATE`
    const existing = await tx.stripeRefund.findUnique({
      where: { id: refund.id },
      select: { orderId: true, revision: true },
    })
    if (existing && existing.orderId !== order.id) {
      await finishWebhookEvent(tx, event.id, 'REFUND_ORDER_MISMATCH')
      return
    }
    // If another event wrote this refund during the Stripe lookup, fetch it again.
    if (existing?.revision !== revision) return 'REFUND_STATE_CHANGED'

    const status = refund.status as StripeRefundStatus
    if (status === 'succeeded') {
      const { _sum } = await tx.stripeRefund.aggregate({
        where: { orderId: order.id, status, id: { not: refund.id } },
        _sum: { amount: true },
      })
      if ((_sum.amount ?? 0n) + amount > order.amountTotal) {
        await finishWebhookEvent(tx, event.id, 'REFUND_TOTAL_EXCEEDS_ORDER')
        return
      }
    }

    await tx.stripeRefund.upsert({
      where: { id: refund.id },
      create: { id: refund.id, orderId: order.id, amount, status },
      update: { amount, status, revision: { increment: 1 } },
    })
    await finishWebhookEvent(tx, event.id)
  }
}
