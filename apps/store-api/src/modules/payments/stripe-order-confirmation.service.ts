import { Injectable } from '@nestjs/common'
import { orderItemSnapshotSchema } from '@repo/types/payment-order'
import { PrismaService } from '../../database/prisma.service'
import type {
  Prisma,
  StripeWebhookInboxEvent,
} from '../../generated/prisma/client'
import {
  getVerifiedCheckoutAttemptId,
  matchesCheckoutAttempt,
} from '../checkout/checkout-session-identity'
import {
  StripeCheckoutGateway,
  type StripeCheckoutConfirmation,
} from '../checkout/stripe-checkout.gateway'
import {
  asyncPaymentSucceededEvent,
  canProcessWebhook,
  checkoutPaymentEvents,
  finishWebhookEvent,
  isMissingStripeResource,
  lockPendingWebhookEvent,
  markWebhookForReview,
  retryWebhookEvent,
} from './stripe-webhook-processing'

const itemsSchema = orderItemSnapshotSchema.array().min(1)

@Injectable()
export class StripeOrderConfirmationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stripe: StripeCheckoutGateway,
  ) {}

  async processEvent(event: StripeWebhookInboxEvent) {
    if (!canProcessWebhook(event, checkoutPaymentEvents)) return

    if (!event.stripeSessionId) {
      await markWebhookForReview(this.prisma, event, 'MISSING_STRIPE_SESSION')
      return
    }

    let sandboxAccountId: string
    try {
      sandboxAccountId = await this.stripe.getSandboxAccountId()
    } catch {
      await retryWebhookEvent(
        this.prisma,
        event,
        'STRIPE_ACCOUNT_LOOKUP_FAILED',
      )
      return
    }

    let session: StripeCheckoutConfirmation
    try {
      session = await this.stripe.retrieveForConfirmation(event.stripeSessionId)
    } catch (error) {
      if (isMissingStripeResource(error)) {
        await markWebhookForReview(
          this.prisma,
          event,
          'STRIPE_SESSION_NOT_FOUND',
        )
      } else {
        await retryWebhookEvent(this.prisma, event, 'STRIPE_LOOKUP_FAILED')
      }
      return
    }

    let retryReason: string | undefined
    try {
      retryReason = await this.prisma.$transaction((tx) =>
        this.confirm(tx, event, session, sandboxAccountId),
      )
    } catch {
      retryReason = 'ORDER_TRANSACTION_FAILED'
    }
    if (retryReason) await retryWebhookEvent(this.prisma, event, retryReason)
  }

  private async confirm(
    tx: Prisma.TransactionClient,
    event: StripeWebhookInboxEvent,
    session: StripeCheckoutConfirmation,
    sandboxAccountId: string,
  ) {
    // Serialize retries of this event and payment events for the same checkout.
    if (!(await lockPendingWebhookEvent(tx, event))) return

    const checkoutAttemptId = getVerifiedCheckoutAttemptId(
      session,
      event.stripeSessionId,
    )
    if (!checkoutAttemptId) {
      await finishWebhookEvent(tx, event.id, 'STRIPE_SESSION_MISMATCH')
      return
    }

    await tx.$queryRaw`SELECT "id" FROM "CheckoutAttempt" WHERE "id" = ${checkoutAttemptId}::uuid FOR UPDATE`
    const attempt = await tx.checkoutAttempt.findUnique({
      where: { id: checkoutAttemptId },
    })
    if (
      !attempt ||
      !matchesCheckoutAttempt(session, attempt, sandboxAccountId)
    ) {
      await finishWebhookEvent(tx, event.id, 'CHECKOUT_ATTEMPT_MISMATCH')
      return
    }

    if (session.paymentStatus !== 'paid') {
      if (event.eventType === asyncPaymentSucceededEvent)
        return 'STRIPE_PAYMENT_PENDING'
      await finishWebhookEvent(tx, event.id)
      return
    }

    const items = itemsSchema.safeParse(attempt.itemsSnapshot)
    if (
      !items.success ||
      items.data.reduce(
        (sum, item) => sum + BigInt(item.unitAmount) * BigInt(item.quantity),
        0n,
      ) !== attempt.amountTotal
    ) {
      await finishWebhookEvent(tx, event.id, 'INVALID_ORDER_SNAPSHOT')
      return
    }

    if (!attempt.stripeSessionId) {
      const owner = await tx.checkoutAttempt.findUnique({
        where: { stripeSessionId: session.id },
        select: { id: true },
      })
      if (owner) {
        await finishWebhookEvent(tx, event.id, 'STRIPE_SESSION_ALREADY_BOUND')
        return
      }
    }

    const paymentIntentId = session.stripePaymentIntentId || null
    if (paymentIntentId && paymentIntentId !== attempt.stripePaymentIntentId) {
      if (attempt.stripePaymentIntentId) {
        await finishWebhookEvent(tx, event.id, 'STRIPE_PAYMENT_INTENT_MISMATCH')
        return
      }
      const owner = await tx.checkoutAttempt.findUnique({
        where: { stripePaymentIntentId: paymentIntentId },
        select: { id: true },
      })
      if (owner && owner.id !== attempt.id) {
        await finishWebhookEvent(
          tx,
          event.id,
          'STRIPE_PAYMENT_INTENT_ALREADY_BOUND',
        )
        return
      }
    }
    if (
      !attempt.stripeSessionId ||
      (paymentIntentId && !attempt.stripePaymentIntentId)
    ) {
      await tx.checkoutAttempt.update({
        where: { id: attempt.id },
        data: {
          stripeSessionId: session.id,
          stripePaymentIntentId: paymentIntentId ?? undefined,
        },
      })
    }
    await tx.order.upsert({
      where: { checkoutAttemptId: attempt.id },
      create: {
        checkoutAttemptId: attempt.id,
        userId: attempt.userId,
        amountTotal: attempt.amountTotal,
        currency: attempt.currency,
        itemsSnapshot: items.data,
      },
      update: {},
    })
    const reviewReason =
      paymentIntentId || attempt.stripePaymentIntentId
        ? undefined
        : 'MISSING_STRIPE_PAYMENT_INTENT'
    await finishWebhookEvent(tx, event.id, reviewReason)
  }
}
