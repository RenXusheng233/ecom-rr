import { Controller, Get, Header, UseGuards } from '@nestjs/common'
import type { AdminPaymentIssue } from '@repo/types/admin-payment-issues'
import { PrismaService } from '../../database/prisma.service'
import { LocalAdminGuard } from '../auth/local-session.guard'
import { paymentIssues } from './payment-issues'

type IssueRow = Omit<AdminPaymentIssue, 'receivedAt' | 'nextRetryAt'> & {
  receivedAt: Date
  nextAttemptAt: Date
}

@Controller('admin/payment-issues')
@UseGuards(LocalAdminGuard)
export class AdminPaymentIssuesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(): Promise<AdminPaymentIssue[]> {
    const issues = await this.prisma.$queryRaw<IssueRow[]>`
      WITH issues AS (${paymentIssues(new Date())})
      SELECT * FROM issues
      WHERE "isOverdue" OR status = 'NEEDS_REVIEW' OR "attemptCount" > 0
      ORDER BY ("isOverdue" OR status = 'NEEDS_REVIEW') DESC, "receivedAt" DESC, id DESC
      LIMIT 25
    `

    return issues.map(({ receivedAt, nextAttemptAt, ...issue }) => ({
      ...issue,
      receivedAt: receivedAt.toISOString(),
      nextRetryAt:
        issue.status === 'PENDING' ? nextAttemptAt.toISOString() : null,
    }))
  }
}
