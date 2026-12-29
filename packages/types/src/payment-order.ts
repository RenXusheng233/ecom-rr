import { z } from 'zod'

export const paymentStatuses = [
  'CREATING',
  'OPEN',
  'PROCESSING',
  'SUCCEEDED',
  'FAILED',
  'CANCELED',
  'EXPIRED',
] as const
export type PaymentStatus = (typeof paymentStatuses)[number]

// UNKNOWN describes missing evidence during a read, never a stored payment outcome.
export type CheckoutPaymentStatus =
  | Extract<
      PaymentStatus,
      'OPEN' | 'PROCESSING' | 'SUCCEEDED' | 'FAILED' | 'EXPIRED'
    >
  | 'UNKNOWN'

export const refundStatuses = ['NONE', 'PARTIAL', 'FULL'] as const
export type RefundStatus = (typeof refundStatuses)[number]

export const disputeStatuses = ['NONE', 'OPEN', 'RESOLVED'] as const
export type DisputeStatus = (typeof disputeStatuses)[number]

export type StripeDisputeStatus =
  | 'appeal_needs_response'
  | 'appeal_under_review'
  | 'lost'
  | 'needs_response'
  | 'prevented'
  | 'under_review'
  | 'warning_closed'
  | 'warning_needs_response'
  | 'warning_under_review'
  | 'won'

export const checkoutItemInputSchema = z
  .object({
    productId: z.string().trim().min(1),
    quantity: z.number().int().safe().positive(),
    selectedSize: z.string().trim().min(1),
    selectedColor: z.string().trim().min(1),
  })
  .strict()

export const checkoutRequestSchema = z
  .object({
    cart: z.array(checkoutItemInputSchema).min(1),
  })
  .strict()

export type CheckoutItemInput = z.infer<typeof checkoutItemInputSchema>
export type CheckoutRequest = z.infer<typeof checkoutRequestSchema>

export const checkoutStartSchema = checkoutRequestSchema.extend({
  source: z.enum(['cart', 'buy-now']).default('cart'),
  decision: z
    .object({
      attemptId: z.string().uuid(),
      action: z.enum(['resume', 'new', 'check']),
    })
    .strict()
    .optional(),
})
export type CheckoutStart = z.infer<typeof checkoutStartSchema>
export type CheckoutReview = {
  attemptId: string
  paymentStatus: CheckoutPaymentStatus
  amountTotal: number
  currency: string
  createdAt: string
  action: 'resume' | 'new' | null
  requiresReconciliation?: true
}

export const shippingSnapshotSchema = z
  .object({
    name: z.string().min(1),
    line1: z.string().min(1),
    line2: z.string().nullable(),
    city: z.string().nullable(),
    state: z.string().nullable(),
    postalCode: z.string().nullable(),
    country: z.string().min(1),
    phone: z.string().nullable().optional(),
  })
  .strict()

export type ShippingSnapshot = z.infer<typeof shippingSnapshotSchema>

export const orderItemSnapshotSchema = z
  .object({
    productId: z.string().min(1),
    name: z.string().min(1),
    unitAmount: z.number().int().safe().nonnegative(),
    quantity: z.number().int().safe().positive(),
    selectedSize: z.string().min(1),
    selectedColor: z.string().min(1),
  })
  .strict()

export type OrderItemSnapshot = z.infer<typeof orderItemSnapshotSchema>
