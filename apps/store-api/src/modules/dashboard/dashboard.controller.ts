import { Controller, Get, Header, UseGuards } from '@nestjs/common'
import type { AdminDashboardSummary } from '@repo/types/admin-dashboard'
import { PrismaService } from '../../database/prisma.service'
import { CatalogAdminGuard } from '../catalog/catalog-admin.guard'
import { CatalogService } from '../catalog/catalog.service'

const monthCount = 8
const recentLimit = 5

@Controller('admin/dashboard')
@UseGuards(CatalogAdminGuard)
export class DashboardController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async readSummary(): Promise<AdminDashboardSummary> {
    const now = new Date()
    const year = now.getUTCFullYear()
    const firstMonth = now.getUTCMonth() - monthCount + 1
    const start = new Date(Date.UTC(year, firstMonth, 1))

    // Prisma stores these timestamps without an offset. Group and filter them in UTC.
    const [monthTotals, orders, products] = await Promise.all([
      this.prisma.$queryRaw<AdminDashboardSummary['monthlyOrders']>`
        SELECT to_char(date_trunc('month', "confirmedAt"), 'YYYY-MM') AS month,
          COUNT(*)::integer AS count
        FROM "Order"
        WHERE "confirmedAt" BETWEEN ${start.toISOString()}::timestamp AND ${now.toISOString()}::timestamp
        GROUP BY 1
      `,
      this.prisma.order.findMany({
        where: { confirmedAt: { lte: now } },
        orderBy: [{ confirmedAt: 'desc' }, { id: 'desc' }],
        take: recentLimit,
        select: { id: true, amountTotal: true, currency: true },
      }),
      this.catalog.listProducts({ limit: recentLimit }),
    ])

    const counts = new Map(
      monthTotals.map(({ month, count }) => [month, count]),
    )
    const monthlyOrders = Array.from({ length: monthCount }, (_, offset) => {
      const month = new Date(Date.UTC(year, firstMonth + offset, 1))
        .toISOString()
        .slice(0, 7)
      return { month, count: counts.get(month) ?? 0 }
    })

    return {
      monthlyOrders,
      recentOrders: orders.map((order) => ({
        ...order,
        amountTotal: Number(order.amountTotal),
      })),
      recentProducts: products.map(({ id, name, price, images }) => {
        const imageUrl =
          images && typeof images === 'object' && !Array.isArray(images)
            ? Object.values(images).find(
                (image): image is string =>
                  typeof image === 'string' && image.length > 0,
              )
            : undefined
        return { id, name, price, imageUrl: imageUrl ?? null }
      }),
    }
  }
}
