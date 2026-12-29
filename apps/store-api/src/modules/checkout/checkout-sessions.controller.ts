import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common'
import { checkoutStartSchema } from '@repo/types/payment-order'
import { PrismaService } from '../../database/prisma.service'
import {
  StorefrontSessionGuard,
  type StorefrontRequest,
} from '../auth/storefront-session.guard'
import {
  orderPaymentSelect,
  summarizeOrderPayment,
} from '../orders/order-payment-summary'
import { CheckoutSessionService } from './checkout-session.service'
import { pendingPaymentStatus } from './checkout-payment-status'
import { StripeCheckoutGateway } from './stripe-checkout.gateway'

@Controller('sessions')
@UseGuards(StorefrontSessionGuard)
export class CheckoutSessionsController {
  constructor(
    private readonly checkout: CheckoutSessionService,
    private readonly prisma: PrismaService,
    private readonly stripe: StripeCheckoutGateway,
  ) {}

  @Post('create-checkout-session')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async create(
    @Req() request: StorefrontRequest,
    @Headers('idempotency-key') clientRequestId: string | undefined,
    @Body() body: unknown,
  ) {
    const parsed = checkoutStartSchema.safeParse(body)
    if (!parsed.success) {
      throw new BadRequestException({
        error: { code: 'INVALID_CHECKOUT_REQUEST' },
      })
    }
    const { cart, source, decision } = parsed.data
    const session = await this.checkout.createOrResume({
      userId: request.storeUserId,
      clientRequestId: clientRequestId ?? '',
      request: { cart },
      source,
      decision,
    })
    return { checkoutSessionClientSecret: session.checkoutSessionClientSecret }
  }

  @Get(':sessionId')
  @Header('Cache-Control', 'private, no-store')
  async status(
    @Req() request: StorefrontRequest,
    @Param('sessionId') stripeSessionId: string,
    @Query('view') view?: string,
  ) {
    const attempt = await this.prisma.checkoutAttempt.findFirst({
      where: { stripeSessionId, userId: request.storeUserId },
      select: {
        id: true,
        stripeSessionId: true,
        stripePaymentIntentId: true,
        stripeAccountId: true,
        amountTotal: true,
        currency: true,
        order: { select: { id: true, ...orderPaymentSelect } },
      },
    })
    if (!attempt)
      throw new NotFoundException({
        error: { code: 'CHECKOUT_SESSION_NOT_FOUND' },
      })
    const orderStatus = attempt.order ? 'CONFIRMED' : 'PENDING'
    if (view === 'order') return { orderStatus }
    const summary = attempt.order ? summarizeOrderPayment(attempt.order) : null
    return {
      paymentAttemptId: attempt.id,
      orderId: attempt.order?.id ?? null,
      paymentStatus: attempt.order
        ? 'SUCCEEDED'
        : await pendingPaymentStatus(attempt, this.stripe),
      orderStatus,
      refundStatus: summary?.refundStatus ?? 'NONE',
      disputeStatus: summary?.disputeStatus ?? 'NONE',
      amountTotal: Number(attempt.amountTotal),
      currency: attempt.currency,
    }
  }
}
