import { Controller, Get, Header, UseGuards } from '@nestjs/common'
import type { AdminPaymentIssue } from '@repo/types/admin-payment-issues'
import { PrismaService } from '../../database/prisma.service'
import { CatalogAdminGuard } from '../catalog/catalog-admin.guard'

@Controller('admin/payment-issues')
@UseGuards(CatalogAdminGuard)
export class AdminPaymentIssuesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(): Promise<AdminPaymentIssue[]> {
    const issues = await this.prisma.stripeWebhookInboxEvent.findMany({
      where: {
        OR: [
          { status: 'NEEDS_REVIEW' },
          { status: 'PENDING', attemptCount: { gt: 0 } },
        ],
      },
      orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
      take: 25,
      select: {
        id: true,
        eventType: true,
        stripeSessionId: true,
        stripeRefundId: true,
        stripeDisputeId: true,
        status: true,
        attemptCount: true,
        lastError: true,
        receivedAt: true,
        nextAttemptAt: true,
      },
    })

    return issues.map(({ receivedAt, nextAttemptAt, status, ...issue }) => ({
      ...issue,
      status: status === 'PENDING' ? 'PENDING' : 'NEEDS_REVIEW',
      receivedAt: receivedAt.toISOString(),
      nextRetryAt: status === 'PENDING' ? nextAttemptAt.toISOString() : null,
    }))
  }
}
