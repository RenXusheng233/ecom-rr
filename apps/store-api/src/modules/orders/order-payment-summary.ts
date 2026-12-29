import type { AdminOrderListItem } from '@repo/types/order'
import type { StripeDisputeStatus } from '@repo/types/payment-order'
import type { Prisma } from '../../generated/prisma/client'

export const orderPaymentSelect = {
  amountTotal: true,
  refunds: { where: { status: 'succeeded' }, select: { amount: true } },
  disputes: {
    orderBy: [{ stripeCreatedAt: 'desc' }, { id: 'desc' }],
    select: { status: true },
  },
} satisfies Prisma.OrderSelect

const resolvedDisputeStatuses = new Set<StripeDisputeStatus>([
  'lost',
  'prevented',
  'warning_closed',
  'won',
])

export function summarizeOrderPayment(
  order: Prisma.OrderGetPayload<{ select: typeof orderPaymentSelect }>,
): Pick<
  AdminOrderListItem,
  'amountRefunded' | 'refundStatus' | 'disputeStatus' | 'stripeDisputeStatus'
> {
  const refunded = order.refunds.reduce(
    (sum, refund) => sum + refund.amount,
    0n,
  )
  // An open dispute takes priority even if a newer one has already closed.
  const openDispute = order.disputes.find(
    ({ status }) => !resolvedDisputeStatuses.has(status),
  )
  const dispute = openDispute ?? order.disputes[0]
  return {
    amountRefunded: Number(refunded),
    refundStatus:
      refunded === 0n
        ? 'NONE'
        : refunded >= order.amountTotal
          ? 'FULL'
          : 'PARTIAL',
    disputeStatus: openDispute ? 'OPEN' : dispute ? 'RESOLVED' : 'NONE',
    stripeDisputeStatus: dispute?.status ?? null,
  }
}
