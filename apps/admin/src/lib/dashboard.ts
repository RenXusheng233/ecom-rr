import type { AdminDashboardSummary } from '@repo/types/admin-dashboard'

const monthYear = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

export function summarizeMonthlyOrders(
  months: AdminDashboardSummary['monthlyOrders'],
) {
  // Store API returns consecutive UTC months, oldest first, including zeros.
  const first = months[0]
  const current = months.at(-1)
  const previous = months.at(-2)
  if (!first || !current || !previous) return null

  return {
    period: [first.month, current.month]
      .map((month) => monthYear.format(new Date(`${month}-01T00:00:00Z`)))
      .join(' – '),
    thisMonth: current.count,
    lastMonth: previous.count,
    total: months.reduce((sum, { count }) => sum + count, 0),
  }
}
