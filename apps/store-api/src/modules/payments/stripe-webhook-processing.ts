import type {
  Prisma,
  StripeWebhookInboxEvent,
} from '../../generated/prisma/client'

export const asyncPaymentSucceededEvent =
  'checkout.session.async_payment_succeeded'
export const checkoutPaymentEvents = [
  'checkout.session.completed',
  asyncPaymentSucceededEvent,
]
export const refundEvents = [
  'refund.created',
  'refund.updated',
  'refund.failed',
]
export const disputeEvents = [
  'charge.dispute.created',
  'charge.dispute.updated',
  'charge.dispute.closed',
]
export const supportedWebhookEvents = [
  ...checkoutPaymentEvents,
  ...refundEvents,
  ...disputeEvents,
]

export const missingStripeDisputeReason = 'MISSING_STRIPE_DISPUTE'
export const orderLinkRetryLimit = 5

export function overdueWebhookCutoff(now: Date) {
  return new Date(now.getTime() - 60_000)
}

type Inbox = Pick<Prisma.TransactionClient, 'stripeWebhookInboxEvent'>

export function canProcessWebhook(
  event: StripeWebhookInboxEvent,
  eventTypes: string[],
) {
  return (
    event.status === 'PENDING' &&
    event.nextAttemptAt.getTime() <= Date.now() &&
    eventTypes.includes(event.eventType)
  )
}

export async function lockPendingWebhookEvent(
  tx: Prisma.TransactionClient,
  event: StripeWebhookInboxEvent,
) {
  const pending = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "StripeWebhookInboxEvent"
    WHERE "id" = ${event.id} AND "status" = 'PENDING'
      AND "attemptCount" = ${event.attemptCount}
    FOR UPDATE
  `
  return pending.length > 0
}

export async function lockOrderForWebhook(
  tx: Prisma.TransactionClient,
  orderId: string,
) {
  await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId}::uuid FOR UPDATE`
}

export async function finishWebhookEvent(
  tx: Inbox,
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

export async function markWebhookForReview(
  prisma: Inbox,
  event: StripeWebhookInboxEvent,
  reason: string,
) {
  await prisma.stripeWebhookInboxEvent.updateMany({
    where: {
      id: event.id,
      status: 'PENDING',
      attemptCount: event.attemptCount,
      // A signed resend may have filled a dispute ID since this row was read.
      stripeDisputeId: event.stripeDisputeId,
    },
    data: {
      status: 'NEEDS_REVIEW',
      processedAt: new Date(),
      lastError: reason,
    },
  })
}

export async function retryWebhookEvent(
  prisma: Inbox,
  event: StripeWebhookInboxEvent,
  reason: string,
) {
  const delay = Math.min(5_000 * 2 ** event.attemptCount, 300_000)
  await prisma.stripeWebhookInboxEvent.updateMany({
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

export function isMissingStripeResource(error: unknown) {
  const failure = error as { statusCode?: number; code?: string } | null
  return failure?.statusCode === 404 && failure.code === 'resource_missing'
}
