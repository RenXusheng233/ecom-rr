import {
  BadRequestException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import type Stripe from 'stripe'
import {
  hashNormalizedCheckoutRequest,
  normalizeCheckoutRequest,
} from '@repo/types/checkout-request'
import type { CheckoutRequest } from '@repo/types/payment-order'
import { PrismaService } from '../../database/prisma.service'
import type { CheckoutAttempt, Prisma } from '../../generated/prisma/client'
import { CheckoutPricingService } from './checkout-pricing.service'
import {
  StripeCheckoutGateway,
  type StripeCheckoutSession,
} from './stripe-checkout.gateway'

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
// Leave room for the Stripe request to finish before its idempotency key can be pruned.
const STRIPE_RETRY_WINDOW_MS = 23 * 60 * 60 * 1000
const STRIPE_LINE_ITEM_LIMIT = 100
const STRIPE_USD_AMOUNT_LIMIT = 99_999_999

function retryableCheckout() {
  return new ServiceUnavailableException({
    error: {
      code: 'CHECKOUT_CREATION_RETRYABLE',
      message: 'Retry with the same checkout key',
    },
  })
}

@Injectable()
export class CheckoutSessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: CheckoutPricingService,
    private readonly stripe: StripeCheckoutGateway,
  ) {}

  async createOrResume(input: {
    userId: string
    clientRequestId: string
    request: CheckoutRequest
  }) {
    if (!UUID_PATTERN.test(input.clientRequestId)) {
      throw new BadRequestException({
        error: { code: 'IDEMPOTENCY_KEY_REQUIRED' },
      })
    }
    const clientRequestId = input.clientRequestId.toLowerCase()
    let request: CheckoutRequest
    try {
      request = normalizeCheckoutRequest(input.request)
    } catch {
      throw new BadRequestException({
        error: { code: 'INVALID_CHECKOUT_REQUEST' },
      })
    }
    if (request.cart.length > STRIPE_LINE_ITEM_LIMIT) {
      throw new BadRequestException({
        error: {
          code: 'CHECKOUT_LIMIT_EXCEEDED',
          message: 'Checkout supports up to 100 line items',
        },
      })
    }
    const requestHash = hashNormalizedCheckoutRequest(request)
    const stripeAccountId = await this.getSandboxAccountId()
    const attempt = await this.findOrCreateAttempt(
      input.userId,
      clientRequestId,
      requestHash,
      request,
      stripeAccountId,
    )

    if (attempt.requestHash !== requestHash) {
      throw new ConflictException({ error: { code: 'IDEMPOTENCY_KEY_REUSED' } })
    }
    if (attempt.stripeAccountId !== stripeAccountId) {
      throw new ServiceUnavailableException({
        error: {
          code: 'CHECKOUT_SANDBOX_MISMATCH',
          message: 'The original Stripe sandbox must be verified',
        },
      })
    }
    const stripeSessionId =
      attempt.stripeSessionId ?? (await this.createSession(attempt))
    return this.readSession(attempt, stripeSessionId)
  }

  private async getSandboxAccountId() {
    try {
      const accountId = await this.stripe.getSandboxAccountId()
      if (accountId) return accountId
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error
    }
    throw new ServiceUnavailableException({
      error: {
        code: 'CHECKOUT_SANDBOX_UNAVAILABLE',
        message: 'The Stripe sandbox could not be verified',
      },
    })
  }

  private async createSession(attempt: CheckoutAttempt) {
    if (Date.now() - attempt.createdAt.getTime() >= STRIPE_RETRY_WINDOW_MS) {
      throw new ServiceUnavailableException({
        error: {
          code: 'CHECKOUT_RECONCILIATION_REQUIRED',
          message: 'The previous Stripe result needs reconciliation',
        },
      })
    }

    let session: StripeCheckoutSession
    try {
      session = await this.stripe.create(
        attempt.stripeRequest as unknown as Stripe.Checkout.SessionCreateParams,
        `checkout-session:${attempt.id}:v1`,
      )
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error
      const rejected = error as
        | { type?: string; statusCode?: number; code?: string }
        | null
        | undefined
      if (
        rejected?.type === 'StripeInvalidRequestError' &&
        rejected.statusCode === 400 &&
        rejected.code !== 'idempotency_key_in_use'
      ) {
        throw new UnprocessableEntityException({
          error: { code: 'CHECKOUT_CREATION_FAILED' },
        })
      }
      throw retryableCheckout()
    }
    this.checkSessionAmount(attempt, session)

    try {
      const { count } = await this.prisma.checkoutAttempt.updateMany({
        where: { id: attempt.id, stripeSessionId: null },
        data: { stripeSessionId: session.id },
      })
      if (count === 0) {
        const persisted = await this.prisma.checkoutAttempt.findUniqueOrThrow({
          where: { id: attempt.id },
        })
        if (persisted.stripeSessionId !== session.id) throw retryableCheckout()
      }
    } catch {
      throw retryableCheckout()
    }
    return session.id
  }

  private findOrCreateAttempt(
    userId: string,
    clientRequestId: string,
    requestHash: string,
    request: CheckoutRequest,
    stripeAccountId: string,
  ) {
    const where = { userId_clientRequestId: { userId, clientRequestId } }
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.checkoutAttempt.findUnique({ where })
      if (existing) return existing

      const id = randomUUID()
      const returnUrl = this.stripe.getReturnUrl()
      const priced = await this.pricing.priceCart(request, tx)
      if (priced.amountTotal > STRIPE_USD_AMOUNT_LIMIT) {
        throw new BadRequestException({
          error: {
            code: 'CHECKOUT_LIMIT_EXCEEDED',
            message: 'Checkout total exceeds the Stripe USD limit',
          },
        })
      }
      const metadata = { checkoutAttemptId: id }
      const stripeRequest = {
        mode: 'payment',
        ui_mode: 'custom',
        return_url: returnUrl,
        adaptive_pricing: { enabled: false },
        phone_number_collection: { enabled: true },
        client_reference_id: id,
        metadata,
        payment_intent_data: { metadata },
        line_items: priced.items.map((item) => ({
          price_data: {
            currency: priced.currency,
            product_data: { name: item.name },
            unit_amount: item.unitAmount,
          },
          quantity: item.quantity,
        })),
      } satisfies Stripe.Checkout.SessionCreateParams & Prisma.InputJsonObject

      await tx.checkoutAttempt.createMany({
        skipDuplicates: true,
        data: {
          id,
          userId,
          clientRequestId,
          requestHash,
          amountTotal: BigInt(priced.amountTotal),
          currency: priced.currency,
          itemsSnapshot: priced.items,
          stripeRequest,
          stripeAccountId,
        },
      })
      return tx.checkoutAttempt.findUniqueOrThrow({ where })
    })
  }

  private checkSessionAmount(
    attempt: CheckoutAttempt,
    session: StripeCheckoutSession,
  ) {
    if (
      session.livemode ||
      !session.id ||
      session.amountTotal !== Number(attempt.amountTotal) ||
      session.currency !== attempt.currency
    ) {
      throw retryableCheckout()
    }
  }

  private async readSession(attempt: CheckoutAttempt, stripeSessionId: string) {
    let session: StripeCheckoutSession
    try {
      session = await this.stripe.retrieve(stripeSessionId)
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error
      throw retryableCheckout()
    }
    this.checkSessionAmount(attempt, session)
    if (session.id !== stripeSessionId) throw retryableCheckout()
    if (session.status === 'expired') {
      throw new ConflictException({
        error: { code: 'CHECKOUT_SESSION_EXPIRED' },
      })
    }
    if (
      (session.status !== 'open' && session.status !== 'complete') ||
      !session.clientSecret
    ) {
      throw retryableCheckout()
    }
    return {
      checkoutAttemptId: attempt.id,
      stripeSessionId: session.id,
      checkoutSessionClientSecret: session.clientSecret,
      amountTotal: Number(attempt.amountTotal),
      currency: attempt.currency,
    }
  }
}
