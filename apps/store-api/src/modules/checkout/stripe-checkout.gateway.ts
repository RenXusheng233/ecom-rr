import { Injectable, ServiceUnavailableException } from '@nestjs/common'
import Stripe from 'stripe'

export type StripeCheckoutSession = {
  id: string
  clientSecret: string | null
  amountTotal: number | null
  currency: string | null
  status: Stripe.Checkout.Session.Status | null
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

  async getSandboxAccountId() {
    const account = (this.accountId ??= this.getClient()
      .accounts.retrieve()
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
    const configured =
      process.env.STORE_CHECKOUT_RETURN_ORIGIN ?? 'http://localhost:3002'
    const url = URL.parse(configured)
    if (
      !url ||
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    ) {
      throw new ServiceUnavailableException({
        error: {
          code: 'CHECKOUT_NOT_CONFIGURED',
          message: 'Configure the storefront origin',
        },
      })
    }
    return `${url.origin}/return?session_id={CHECKOUT_SESSION_ID}`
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
