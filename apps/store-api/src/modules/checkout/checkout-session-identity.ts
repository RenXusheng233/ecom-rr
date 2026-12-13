import type { CheckoutAttempt } from '../../generated/prisma/client'
import type { StripeCheckoutConfirmation } from './stripe-checkout.gateway'

const attemptIdPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

export function getVerifiedCheckoutAttemptId(
  session: StripeCheckoutConfirmation,
  expectedSessionId: string | null,
) {
  const attemptId = session.checkoutAttemptId
  if (
    session.livemode !== false ||
    session.mode !== 'payment' ||
    session.id !== expectedSessionId ||
    !attemptId ||
    !attemptIdPattern.test(attemptId) ||
    session.clientReferenceId !== attemptId
  ) {
    return null
  }
  return attemptId
}

export function matchesCheckoutAttempt(
  session: StripeCheckoutConfirmation,
  attempt: Pick<
    CheckoutAttempt,
    'stripeAccountId' | 'stripeSessionId' | 'currency' | 'amountTotal'
  >,
  sandboxAccountId: string,
) {
  return (
    attempt.stripeAccountId === sandboxAccountId &&
    (!attempt.stripeSessionId || attempt.stripeSessionId === session.id) &&
    session.currency === attempt.currency &&
    session.amountTotal !== null &&
    Number.isSafeInteger(session.amountTotal) &&
    BigInt(session.amountTotal) === attempt.amountTotal
  )
}
