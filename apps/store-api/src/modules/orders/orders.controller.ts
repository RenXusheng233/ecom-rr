import { Controller, Get, Header, Req, UseGuards } from '@nestjs/common'
import type { AdminOrderListItem, OrderListItem } from '@repo/types/order'
import {
  orderItemSnapshotSchema,
  type StripeDisputeStatus,
} from '@repo/types/payment-order'
import { PrismaService } from '../../database/prisma.service'
import { LocalAdminGuard } from '../auth/local-session.guard'
import {
  StorefrontSessionGuard,
  type StorefrontRequest,
} from '../auth/storefront-session.guard'
import {
  orderPaymentSelect,
  summarizeOrderPayment,
} from './order-payment-summary'

@Controller()
export class OrdersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('user-orders')
  @UseGuards(StorefrontSessionGuard)
  @Header('Cache-Control', 'private, no-store')
  async customerOrders(
    @Req() request: StorefrontRequest,
  ): Promise<OrderListItem[]> {
    const orders = await this.listOrders({ userId: request.storeUserId })
    return orders.map(({ order }) => order)
  }

  @Get('orders')
  @UseGuards(LocalAdminGuard)
  @Header('Cache-Control', 'private, no-store')
  async adminOrders(): Promise<AdminOrderListItem[]> {
    const orders = await this.listOrders()
    return orders.map(({ order, stripeDisputeStatus }) => ({
      ...order,
      stripeDisputeStatus,
    }))
  }

  private async listOrders(where?: { userId: string }): Promise<
    {
      order: OrderListItem
      stripeDisputeStatus: StripeDisputeStatus | null
    }[]
  > {
    const orders = await this.prisma.order.findMany({
      where,
      orderBy: [{ confirmedAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        userId: true,
        ...orderPaymentSelect,
        currency: true,
        itemsSnapshot: true,
        confirmedAt: true,
      },
    })
    return orders.map((order) => {
      const summary = summarizeOrderPayment(order)
      return {
        order: {
          _id: order.id,
          orderId: order.id,
          userId: order.userId,
          email: null,
          paymentStatus: 'SUCCEEDED',
          refundStatus: summary.refundStatus,
          disputeStatus: summary.disputeStatus,
          amountTotal: Number(order.amountTotal),
          amountRefunded: summary.amountRefunded,
          currency: order.currency,
          products: orderItemSnapshotSchema.array().parse(order.itemsSnapshot),
          createdAt: order.confirmedAt.toISOString(),
          updatedAt: order.confirmedAt.toISOString(),
        },
        stripeDisputeStatus: summary.stripeDisputeStatus,
      }
    })
  }
}
