import type { PrismaService } from '../../database/prisma.service'
import { Prisma } from '../../generated/prisma/client'
import {
  getVerifiedCheckoutAttemptId,
  matchesCheckoutAttempt,
} from '../checkout/checkout-session-identity'
import type { StripeCheckoutGateway } from '../checkout/stripe-checkout.gateway'

export async function backfillPaymentIntents(
  prisma: PrismaService,
  stripe: StripeCheckoutGateway,
  { apply = false } = {},
) {
  const sandboxAccountId = await stripe.getSandboxAccountId()
  const report = {
    wouldLink: 0,
    linked: 0,
    needsReview: 0,
    lookupFailed: 0,
    changedDuringBackfill: 0,
  }
  const previewedIntentIds = new Set<string>()
  let cursor: string | undefined

  for (;;) {
    const attempts = await prisma.checkoutAttempt.findMany({
      where: {
        id: cursor ? { gt: cursor } : undefined,
        stripePaymentIntentId: null,
        order: { isNot: null },
      },
      orderBy: { id: 'asc' },
      take: 100,
      select: {
        id: true,
        stripeSessionId: true,
        stripeAccountId: true,
        amountTotal: true,
        currency: true,
      },
    })
    if (!attempts.length) return report

    for (const attempt of attempts) {
      cursor = attempt.id
      if (
        !attempt.stripeSessionId ||
        attempt.stripeAccountId !== sandboxAccountId
      ) {
        report.needsReview++
        continue
      }

      const session = await stripe
        .retrieveForConfirmation(attempt.stripeSessionId)
        .catch(() => null)
      if (!session) {
        report.lookupFailed++
        continue
      }

      const paymentIntentId = session.stripePaymentIntentId
      if (
        !paymentIntentId ||
        getVerifiedCheckoutAttemptId(session, attempt.stripeSessionId) !==
          attempt.id ||
        !matchesCheckoutAttempt(session, attempt, sandboxAccountId) ||
        session.paymentStatus !== 'paid'
      ) {
        report.needsReview++
        continue
      }

      const owner = await prisma.checkoutAttempt.findUnique({
        where: { stripePaymentIntentId: paymentIntentId },
        select: { id: true },
      })
      if (owner) {
        if (owner.id === attempt.id) report.changedDuringBackfill++
        else report.needsReview++
        continue
      }

      if (!apply) {
        if (previewedIntentIds.has(paymentIntentId)) report.needsReview++
        else {
          previewedIntentIds.add(paymentIntentId)
          report.wouldLink++
        }
        continue
      }

      try {
        const { count } = await prisma.checkoutAttempt.updateMany({
          where: {
            ...attempt,
            stripePaymentIntentId: null,
            order: { isNot: null },
          },
          data: { stripePaymentIntentId: paymentIntentId },
        })
        if (count) report.linked++
        else report.changedDuringBackfill++
      } catch (error) {
        if (
          !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          error.code !== 'P2002'
        ) {
          throw error
        }
        report.needsReview++
      }
    }
  }
}
