import { Prisma } from '../../generated/prisma/client'
import {
  overdueWebhookCutoff,
  supportedWebhookEvents,
} from './stripe-webhook-processing'

// Both Admin views classify the same events before the detail view applies its limit.
export function paymentIssues(now: Date) {
  const cutoff = overdueWebhookCutoff(now)
  return Prisma.sql`
    SELECT id, "eventType", "stripeSessionId", "stripeRefundId", "stripeDisputeId",
           status, "attemptCount", "lastError", "receivedAt", "nextAttemptAt",
           (status = 'PENDING' AND "nextAttemptAt" <= ${cutoff.toISOString()}::timestamp) AS "isOverdue"
    FROM "StripeWebhookInboxEvent"
    WHERE status IN ('PENDING', 'NEEDS_REVIEW')
      AND "eventType" IN (${Prisma.join(supportedWebhookEvents)})
  `
}
