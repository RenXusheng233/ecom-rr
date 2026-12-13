export type AdminPaymentIssue = {
  id: string
  eventType: string
  stripeSessionId: string | null
  stripeRefundId: string | null
  stripeDisputeId: string | null
  status: 'PENDING' | 'NEEDS_REVIEW'
  attemptCount: number
  lastError: string | null
  receivedAt: string
  nextRetryAt: string | null
}
