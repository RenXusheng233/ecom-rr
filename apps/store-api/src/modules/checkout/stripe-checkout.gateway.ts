import { Injectable, ServiceUnavailableException } from '@nestjs/common'
import Stripe from 'stripe'
import { getStorefrontOrigin } from '../../config/storefront-origin'

export type StripeCheckoutSession = {
  id: string
  clientSecret: string | null
  amountTotal: number | null
  currency: string | null
  status: Stripe.Checkout.Session.Status | null
  livemode: boolean
}

export type StripeCheckoutConfirmation = {
  id: string
  stripePaymentIntentId: string | null
  checkoutAttemptId: string | null
  clientReferenceId: string | null
  amountTotal: number | null
  currency: string | null
  mode: Stripe.Checkout.Session.Mode
  paymentStatus: Stripe.Checkout.Session.PaymentStatus
  livemode: boolean
}

export type StripeCheckoutStatus = StripeCheckoutConfirmation & {
  status: Stripe.Checkout.Session.Status | null
  intentStatus: Stripe.PaymentIntent.Status | null
  hasPaymentError: boolean
}

function toConfirmation(
  session: Stripe.Checkout.Session,
): StripeCheckoutConfirmation {
  return {
    id: session.id,
    stripePaymentIntentId:
      typeof session.payment_intent === 'string'
        ? session.payment_intent
        : (session.payment_intent?.id ?? null),
    checkoutAttemptId: session.metadata?.checkoutAttemptId ?? null,
    clientReferenceId: session.client_reference_id,
    amountTotal: session.amount_total,
    currency: session.currency,
    mode: session.mode,
    paymentStatus: session.payment_status,
    livemode: session.livemode,
  }
}

export type StripeRefundSnapshot = {
  id: string
  stripePaymentIntentId: string | null
  amount: number
  currency: string
  status: string | null
}

export type StripeDisputeSnapshot = {
  id: string
  stripePaymentIntentId: string | null
  created: number
  status: string
  livemode: boolean
}

function toCheckoutSession(
  session: Stripe.Checkout.Session,
): StripeCheckoutSession {
  return {
    id: session.id,
    clientSecret: session.client_secret,
    amountTotal: session.amount_total,
    currency: session.currency,
    status: session.status,
    livemode: session.livemode,
  }
}

@Injectable()
export class StripeCheckoutGateway {
  private client?: Stripe
  private accountId?: Promise<string>

  async getSandboxAccountId(options?: Stripe.RequestOptions) {
    const account = (this.accountId ??= this.getClient()
      .accounts.retrieve(options ?? {})
      .then(({ id }) => id))
    try {
      return await account
    } catch (error) {
      if (this.accountId === account) this.accountId = undefined
      throw error
    }
  }

  getReturnUrl() {
    this.getClient()
    const origin = getStorefrontOrigin()
    if (!origin) {
      throw new ServiceUnavailableException({
        error: {
          code: 'CHECKOUT_NOT_CONFIGURED',
          message: 'Configure the storefront origin',
        },
      })
    }
    return `${origin}/return?session_id={CHECKOUT_SESSION_ID}`
  }

  async create(
    params: Stripe.Checkout.SessionCreateParams,
    idempotencyKey: string,
  ) {
    return toCheckoutSession(
      await this.getClient().checkout.sessions.create(params, {
        idempotencyKey,
      }),
    )
  }

  async retrieve(sessionId: string) {
    return toCheckoutSession(
      await this.getClient().checkout.sessions.retrieve(sessionId),
    )
  }

  async retrieveForConfirmation(
    sessionId: string,
  ): Promise<StripeCheckoutConfirmation> {
    const session = await this.getClient().checkout.sessions.retrieve(sessionId)
    return toConfirmation(session)
  }

  async retrieveForStatus(sessionId: string): Promise<StripeCheckoutStatus> {
    const session = await this.getClient().checkout.sessions.retrieve(
      sessionId,
      { expand: ['payment_intent'] },
      { timeout: 5000, maxNetworkRetries: 0 },
    )
    const intent = session.payment_intent
    if (typeof intent === 'string')
      throw new Error('Payment intent unavailable')
    return {
      ...toConfirmation(session),
      status: session.status,
      intentStatus: intent?.status ?? null,
      hasPaymentError: Boolean(intent?.last_payment_error),
    }
  }

  async retrieveRefund(refundId: string): Promise<StripeRefundSnapshot> {
    const refund = await this.getClient().refunds.retrieve(refundId)
    return {
      id: refund.id,
      stripePaymentIntentId:
        typeof refund.payment_intent === 'string'
          ? refund.payment_intent
          : (refund.payment_intent?.id ?? null),
      amount: refund.amount,
      currency: refund.currency,
      status: refund.status,
    }
  }

  async retrieveDispute(disputeId: string): Promise<StripeDisputeSnapshot> {
    const dispute = await this.getClient().disputes.retrieve(disputeId)
    return {
      id: dispute.id,
      stripePaymentIntentId:
        typeof dispute.payment_intent === 'string'
          ? dispute.payment_intent
          : (dispute.payment_intent?.id ?? null),
      created: dispute.created,
      status: dispute.status,
      livemode: dispute.livemode,
    }
  }

  private getClient() {
    if (this.client) return this.client

    const key = process.env.STORE_STRIPE_TEST_SECRET_KEY
    if (!key || !/^(sk|rk)_test_/.test(key)) {
      throw new ServiceUnavailableException({
        error: {
          code: 'CHECKOUT_NOT_CONFIGURED',
          message: 'Configure a Stripe test-mode key',
        },
      })
    }
    this.client = new Stripe(key, { maxNetworkRetries: 2, timeout: 30_000 })
    return this.client
  }
}
