'use client'

import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useAdminQuery } from '@/hooks/use-admin-api'
import { Skeleton } from '@/components/ui/skeleton'

const formatDate = new Intl.DateTimeFormat('en', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
})

export default function PaymentIssuesPage() {
  const {
    data: issues,
    isPending,
    isError,
  } = useAdminQuery('/admin/payment-issues')
  if (isPending)
    return (
      <Skeleton
        role="status"
        aria-label="Loading payment issues"
        className="h-64"
      />
    )

  return (
    <div className="min-w-0 space-y-4 pb-8">
      <div className="rounded-md bg-secondary px-4 py-3">
        <h1 className="font-semibold">Payment Issues</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Up to 25 recent Stripe webhook events awaiting retry or review.
        </p>
      </div>

      {isError ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/10 p-4 text-sm"
        >
          Unable to load payment issues. Refresh the page to try again.
        </p>
      ) : issues.length === 0 ? (
        <p className="rounded-md border p-4 text-sm text-muted-foreground">
          No payment issues to review.
        </p>
      ) : (
        <div className="overflow-hidden rounded-md border">
          <Table aria-label="Recent Stripe webhook issues">
            <TableHeader>
              <TableRow>
                <TableHead>Status</TableHead>
                <TableHead>Stripe event</TableHead>
                <TableHead>Stripe reference</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>Received (UTC)</TableHead>
                <TableHead>Next retry (UTC)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {issues.map((issue) => {
                const needsReview = issue.status === 'NEEDS_REVIEW'

                return (
                  <TableRow key={issue.id}>
                    <TableCell>
                      <Badge
                        variant={needsReview ? 'destructive' : 'secondary'}
                      >
                        {needsReview ? 'Needs review' : 'Retry scheduled'}
                      </Badge>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Retries scheduled: {issue.attemptCount}
                      </p>
                    </TableCell>
                    <TableCell>
                      <p>{issue.eventType}</p>
                      <p className="font-mono text-xs text-muted-foreground">
                        {issue.id}
                      </p>
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {issue.stripeSessionId ??
                        issue.stripeRefundId ??
                        issue.stripeDisputeId ??
                        'Unavailable'}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {issue.lastError ?? 'Unavailable'}
                    </TableCell>
                    <TableCell>
                      <time dateTime={issue.receivedAt}>
                        {formatDate.format(new Date(issue.receivedAt))}
                      </time>
                    </TableCell>
                    <TableCell>
                      {issue.nextRetryAt ? (
                        <time dateTime={issue.nextRetryAt}>
                          {formatDate.format(new Date(issue.nextRetryAt))}
                        </time>
                      ) : (
                        '—'
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
