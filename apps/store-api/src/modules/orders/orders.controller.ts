import { Controller, Get, Header, Req, UseGuards } from '@nestjs/common'
import type { OrderListItem } from '@repo/types/order'
import { orderItemSnapshotSchema } from '@repo/types/payment-order'
import { PrismaService } from '../../database/prisma.service'
import {
  StorefrontSessionGuard,
  type StorefrontRequest,
} from '../auth/storefront-session.guard'
import { CatalogAdminGuard } from '../catalog/catalog-admin.guard'

@Controller()
export class OrdersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('user-orders')
  @UseGuards(StorefrontSessionGuard)
  @Header('Cache-Control', 'private, no-store')
  customerOrders(@Req() request: StorefrontRequest) {
    return this.listOrders({ userId: request.storeUserId })
  }

  @Get('orders')
  @UseGuards(CatalogAdminGuard)
  @Header('Cache-Control', 'private, no-store')
  adminOrders() {
    return this.listOrders()
  }

  private async listOrders(where?: {
    userId: string
  }): Promise<OrderListItem[]> {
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
      return {
        _id: order.id,
        orderId: order.id,
        userId: order.userId,
        email: null,
        paymentStatus: 'SUCCEEDED',
        refundStatus,
        disputeStatus: 'NONE',
        amountTotal: Number(order.amountTotal),
        amountRefunded: Number(refunded),
        currency: order.currency,
        products: orderItemSnapshotSchema.array().parse(order.itemsSnapshot),
        createdAt: order.confirmedAt.toISOString(),
        updatedAt: order.confirmedAt.toISOString(),
      }
    })
  }
}
