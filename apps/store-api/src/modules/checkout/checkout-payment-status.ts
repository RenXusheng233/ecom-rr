import type { CheckoutPaymentStatus } from '@repo/types/payment-order'
import type { CheckoutAttempt } from '../../generated/prisma/client'
import {
  getVerifiedCheckoutAttemptId,
  matchesCheckoutAttempt,
} from './checkout-session-identity'
import type {
  StripeCheckoutGateway,
  StripeCheckoutStatus,
} from './stripe-checkout.gateway'

type PendingAttempt = Pick<
  CheckoutAttempt,
  | 'id'
  | 'stripeAccountId'
  | 'stripeSessionId'
  | 'stripePaymentIntentId'
  | 'currency'
  | 'amountTotal'
>

// Only a locally confirmed order can report SUCCEEDED.
export async function pendingPaymentStatus(
  attempt: PendingAttempt,
  stripe: StripeCheckoutGateway,
): Promise<Exclude<CheckoutPaymentStatus, 'SUCCEEDED'>> {
  if (!attempt.stripeAccountId || !attempt.stripeSessionId) return 'UNKNOWN'

  let session: StripeCheckoutStatus
  try {
    const account = await stripe.getSandboxAccountId({
      timeout: 5000,
      maxNetworkRetries: 0,
    })
    if (account !== attempt.stripeAccountId) return 'UNKNOWN'
    session = await stripe.retrieveForStatus(attempt.stripeSessionId)
    if (
      getVerifiedCheckoutAttemptId(session, attempt.stripeSessionId) !==
        attempt.id ||
      !matchesCheckoutAttempt(session, attempt, account) ||
      (attempt.stripePaymentIntentId &&
        session.stripePaymentIntentId !== attempt.stripePaymentIntentId)
    )
      return 'UNKNOWN'
  } catch {
    return 'UNKNOWN'
  }

  const { status, paymentStatus, intentStatus } = session
  if (paymentStatus === 'paid') {
    return status === 'complete' ? 'PROCESSING' : 'UNKNOWN'
  }
  if (paymentStatus !== 'unpaid') return 'UNKNOWN'
  if (status === 'expired') {
    return intentStatus === null || intentStatus === 'canceled'
      ? 'EXPIRED'
      : 'UNKNOWN'
  }
  if (intentStatus === 'processing' || intentStatus === 'requires_capture') {
    return 'PROCESSING'
  }
  if (status === 'open') {
    // A declined card can still be replaced in the same open checkout.
    return intentStatus === null ||
      intentStatus === 'requires_payment_method' ||
      intentStatus === 'requires_confirmation'
      ? 'OPEN'
      : 'UNKNOWN'
  }
  if (
    status === 'complete' &&
    intentStatus === 'requires_payment_method' &&
    session.hasPaymentError
  ) {
    return 'FAILED'
  }
  return 'UNKNOWN'
}
