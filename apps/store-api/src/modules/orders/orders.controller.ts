import { Controller, Get, Header, Req, UseGuards } from '@nestjs/common'
import type { AdminOrderListItem, OrderListItem } from '@repo/types/order'
import {
  orderItemSnapshotSchema,
  type StripeDisputeStatus,
} from '@repo/types/payment-order'
import { PrismaService } from '../../database/prisma.service'
import {
  StorefrontSessionGuard,
  type StorefrontRequest,
} from '../auth/storefront-session.guard'
import { CatalogAdminGuard } from '../catalog/catalog-admin.guard'

const resolvedDisputeStatuses = new Set<StripeDisputeStatus>([
  'lost',
  'prevented',
  'warning_closed',
  'won',
])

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
  @UseGuards(CatalogAdminGuard)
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
        amountTotal: true,
        currency: true,
        itemsSnapshot: true,
        confirmedAt: true,
        refunds: { where: { status: 'succeeded' }, select: { amount: true } },
        disputes: {
          orderBy: [{ stripeCreatedAt: 'desc' }, { id: 'desc' }],
          select: { status: true },
        },
      },
    })
    return orders.map((order) => {
      const refunded = order.refunds.reduce(
        (sum, refund) => sum + refund.amount,
        0n,
      )
      const refundStatus =
        refunded === 0n
          ? 'NONE'
          : refunded >= order.amountTotal
            ? 'FULL'
            : 'PARTIAL'
      const openDispute = order.disputes.find(
        ({ status }) => !resolvedDisputeStatuses.has(status),
      )
      const dispute = openDispute ?? order.disputes[0]
      return {
        order: {
          _id: order.id,
          orderId: order.id,
          userId: order.userId,
          email: null,
          paymentStatus: 'SUCCEEDED',
          refundStatus,
          disputeStatus: openDispute ? 'OPEN' : dispute ? 'RESOLVED' : 'NONE',
          amountTotal: Number(order.amountTotal),
          amountRefunded: Number(refunded),
          currency: order.currency,
          products: orderItemSnapshotSchema.array().parse(order.itemsSnapshot),
          createdAt: order.confirmedAt.toISOString(),
          updatedAt: order.confirmedAt.toISOString(),
        },
        stripeDisputeStatus: dispute?.status ?? null,
      }
    })
  }
}
