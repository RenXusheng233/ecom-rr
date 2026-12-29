import type { AdminDashboardSummary } from '@repo/types/admin-dashboard'
import {
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Clock,
  ListTree,
  Shirt,
  ShoppingBasket,
  Users,
} from 'lucide-react'
import Link from 'next/link'
import { cn } from '@/lib/utils'
import { Skeleton } from './ui/skeleton'

const metrics = [
  { key: 'customers', label: 'Customers', href: '/users', icon: Users },
  {
    key: 'activeProducts',
    label: 'Active products',
    href: '/products',
    icon: Shirt,
  },
  {
    key: 'categories',
    label: 'Categories',
    href: '/categories',
    icon: ListTree,
  },
  {
    key: 'confirmedOrders',
    label: 'Confirmed orders',
    href: '/orders',
    icon: ShoppingBasket,
  },
] as const

export default function StoreMetrics({
  summary,
  isError,
}: {
  summary?: AdminDashboardSummary
  isError: boolean
}) {
  const loading = !summary && !isError
  const issues = isError ? undefined : summary?.paymentIssues
  const attention = issues && (issues.overdue > 0 || issues.needsReview > 0)
  const StatusIcon = !issues ? Clock : attention ? CircleAlert : CircleCheck

  return (
    <section
      aria-label="Store totals and payment issues"
      className="overflow-hidden rounded-xl border bg-card"
    >
      {(!isError || summary) && (
        <div className="grid grid-cols-2 gap-px bg-border lg:grid-cols-4">
          {metrics.map(({ key, label, href, icon: Icon }) => (
            <Link
              key={key}
              href={href}
              className="flex flex-col justify-between gap-2 bg-card p-4 hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-6"
            >
              <span className="flex items-center justify-between gap-1 text-xs text-muted-foreground min-[380px]:text-sm">
                {label}
                <Icon aria-hidden="true" className="hidden size-4 sm:block" />
              </span>
              {loading ? (
                <Skeleton className="h-8 w-14 motion-reduce:animate-none" />
              ) : (
                <span className="text-2xl font-semibold tabular-nums">
                  {summary?.totals?.[key]?.toLocaleString('en-US') ?? '—'}
                </span>
              )}
            </Link>
          ))}
        </div>
      )}
      <Link
        href="/payment-sync"
        className={cn(
          'flex items-center gap-3 border-t px-4 py-3 text-sm first:border-t-0 hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-6',
          attention &&
            'bg-amber-50 text-amber-950 dark:bg-amber-950/40 dark:text-amber-100',
        )}
      >
        <StatusIcon
          aria-hidden="true"
          className={cn(
            'size-4 shrink-0',
            !issues
              ? 'text-muted-foreground'
              : attention
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-emerald-600 dark:text-emerald-400',
          )}
        />
        <div className="grid gap-1 sm:flex sm:flex-wrap sm:gap-x-4">
          <span className="font-medium">Payment Issues</span>
          {loading ? (
            <Skeleton className="h-5 w-36 motion-reduce:animate-none" />
          ) : !issues ? (
            <span className="text-muted-foreground">Status unavailable</span>
          ) : attention ? (
            <span>
              {issues.overdue} overdue{' '}
              {issues.overdue === 1 ? 'event' : 'events'} · {issues.needsReview}{' '}
              manual {issues.needsReview === 1 ? 'review' : 'reviews'}
            </span>
          ) : (
            <span className="text-muted-foreground">
              No overdue events or manual reviews
            </span>
          )}
        </div>
        <ChevronRight aria-hidden="true" className="ml-auto size-4 shrink-0" />
      </Link>
    </section>
  )
}
