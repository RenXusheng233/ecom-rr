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

const completed = 'checkout.session.completed'
const asyncSucceeded = 'checkout.session.async_payment_succeeded'
const paymentEvents = [completed, asyncSucceeded]
const itemsSchema = orderItemSnapshotSchema.array().min(1)

async function finishEvent(
  tx: Prisma.TransactionClient,
  id: string,
  reason?: string,
) {
  await tx.stripeWebhookInboxEvent.update({
    where: { id },
    data: {
      status: reason ? 'NEEDS_REVIEW' : 'PROCESSED',
      processedAt: new Date(),
      lastError: reason ?? null,
    },
  })
}

@Injectable()
export class StripeOrderConfirmationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stripe: StripeCheckoutGateway,
  ) {}

  async processPending(signal?: AbortSignal) {
    const events = await this.prisma.stripeWebhookInboxEvent.findMany({
      where: {
        status: 'PENDING',
        eventType: { in: paymentEvents },
        nextAttemptAt: { lte: new Date() },
      },
      orderBy: [{ nextAttemptAt: 'asc' }, { receivedAt: 'asc' }, { id: 'asc' }],
      take: 20,
    })
    for (const event of events) {
      if (signal?.aborted) break
      await this.processEvent(event)
    }
  }

  async processEvent(event: StripeWebhookInboxEvent) {
    if (
      event.status !== 'PENDING' ||
      event.nextAttemptAt.getTime() > Date.now() ||
      !paymentEvents.includes(event.eventType)
    )
      return

    if (!event.stripeSessionId) {
      await this.markForReview(event.id, 'MISSING_STRIPE_SESSION')
      return
    }

    let sandboxAccountId: string
    try {
      sandboxAccountId = await this.stripe.getSandboxAccountId()
    } catch {
      await this.retry(event, 'STRIPE_ACCOUNT_LOOKUP_FAILED')
      return
    }

    let session: StripeCheckoutConfirmation
    try {
      session = await this.stripe.retrieveForConfirmation(event.stripeSessionId)
    } catch (error) {
      const failure = error as
        | { statusCode?: number; code?: string }
        | null
        | undefined
      if (failure?.statusCode === 404 && failure.code === 'resource_missing') {
        await this.markForReview(event.id, 'STRIPE_SESSION_NOT_FOUND')
      } else {
        await this.retry(event, 'STRIPE_LOOKUP_FAILED')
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
    if (retryReason) await this.retry(event, retryReason)
  }

  private async confirm(
    tx: Prisma.TransactionClient,
    event: StripeWebhookInboxEvent,
    session: StripeCheckoutConfirmation,
    sandboxAccountId: string,
  ) {
    // Serialize retries of this event and payment events for the same checkout.
    const pending = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "StripeWebhookInboxEvent"
      WHERE "id" = ${event.id} AND "status" = 'PENDING' FOR UPDATE
    `
    if (!pending.length) return

    const checkoutAttemptId = getVerifiedCheckoutAttemptId(
      session,
      event.stripeSessionId,
    )
    if (!checkoutAttemptId) {
      await finishEvent(tx, event.id, 'STRIPE_SESSION_MISMATCH')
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
      await finishEvent(tx, event.id, 'CHECKOUT_ATTEMPT_MISMATCH')
      return
    }

    if (session.paymentStatus !== 'paid') {
      if (event.eventType === asyncSucceeded) return 'STRIPE_PAYMENT_PENDING'
      await finishEvent(tx, event.id)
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
      await finishEvent(tx, event.id, 'INVALID_ORDER_SNAPSHOT')
      return
    }

    if (!attempt.stripeSessionId) {
      const owner = await tx.checkoutAttempt.findUnique({
        where: { stripeSessionId: session.id },
        select: { id: true },
      })
      if (owner) {
        await finishEvent(tx, event.id, 'STRIPE_SESSION_ALREADY_BOUND')
        return
      }
    }

    const paymentIntentId = session.stripePaymentIntentId || null
    if (paymentIntentId && paymentIntentId !== attempt.stripePaymentIntentId) {
      if (attempt.stripePaymentIntentId) {
        await finishEvent(tx, event.id, 'STRIPE_PAYMENT_INTENT_MISMATCH')
        return
      }
      const owner = await tx.checkoutAttempt.findUnique({
        where: { stripePaymentIntentId: paymentIntentId },
        select: { id: true },
      })
      if (owner && owner.id !== attempt.id) {
        await finishEvent(tx, event.id, 'STRIPE_PAYMENT_INTENT_ALREADY_BOUND')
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
    await finishEvent(tx, event.id, reviewReason)
  }

  private async markForReview(id: string, reason: string) {
    await this.prisma.stripeWebhookInboxEvent.updateMany({
      where: { id, status: 'PENDING' },
      data: {
        status: 'NEEDS_REVIEW',
        processedAt: new Date(),
        lastError: reason,
      },
    })
  }

  private async retry(event: StripeWebhookInboxEvent, reason: string) {
    const delay = Math.min(5_000 * 2 ** event.attemptCount, 300_000)
    await this.prisma.stripeWebhookInboxEvent.updateMany({
      where: {
        id: event.id,
        status: 'PENDING',
        attemptCount: event.attemptCount,
      },
      data: {
        attemptCount: { increment: 1 },
        nextAttemptAt: new Date(Date.now() + delay),
        lastError: reason,
      },
    })
  }
}
