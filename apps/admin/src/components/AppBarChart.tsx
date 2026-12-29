'use client'

import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart'
import { Skeleton } from '@/components/ui/skeleton'
import { summarizeMonthlyOrders } from '@/lib/dashboard'
import type { AdminDashboardSummary } from '@repo/types/admin-dashboard'
import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from 'recharts'

const chartConfig = {
  count: {
    label: 'Confirmed orders',
    color: 'var(--chart-1)',
  },
} satisfies ChartConfig

const monthFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  timeZone: 'UTC',
})

export default function AppBarChart({
  data,
}: {
  data?: AdminDashboardSummary['monthlyOrders']
}) {
  const summary = data && summarizeMonthlyOrders(data)
  return (
    <section className="rounded-xl border bg-card p-4 sm:p-6">
      <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">Confirmed orders</h2>
        {summary && (
          <span className="text-sm text-muted-foreground">
            {summary.period} · UTC
          </span>
        )}
      </div>
      {!data ? (
        <Skeleton className="h-64 motion-reduce:animate-none sm:h-48" />
      ) : !summary ? (
        <p className="text-sm text-muted-foreground">
          Monthly order counts unavailable.
        </p>
      ) : (
        <div className="grid items-center gap-6 sm:grid-cols-[10rem_minmax(0,1fr)] lg:grid-cols-[14rem_minmax(0,1fr)]">
          <dl className="grid grid-cols-[1fr_1fr_auto] gap-2 text-xs tabular-nums min-[380px]:text-sm sm:grid-cols-1 sm:gap-4">
            <div>
              <dt className="text-muted-foreground">This month</dt>
              <dd className="mt-1 text-2xl font-semibold tracking-tight sm:text-4xl">
                {summary.thisMonth}
              </dd>
            </div>
            <div className="sm:flex sm:justify-between">
              <dt className="text-muted-foreground">Last month</dt>
              <dd className="mt-1 text-2xl font-medium sm:mt-0 sm:text-sm">
                {summary.lastMonth}
              </dd>
            </div>
            <div className="sm:flex sm:justify-between sm:border-t sm:pt-4">
              <dt className="text-muted-foreground">
                {data.length}-month total
              </dt>
              <dd className="mt-1 text-2xl font-medium sm:mt-0 sm:text-sm">
                {summary.total}
              </dd>
            </div>
          </dl>
          {summary.total === 0 ? (
            <p className="grid h-40 place-items-center rounded-lg bg-muted/50 text-center text-sm text-muted-foreground sm:h-48">
              No confirmed orders in this period.
            </p>
          ) : (
            <ChartContainer
              config={chartConfig}
              className="aspect-auto h-40 w-full sm:h-48"
            >
              <BarChart accessibilityLayer data={data}>
                <CartesianGrid vertical={false} />
                <XAxis
                  dataKey="month"
                  interval={0}
                  fontSize={11}
                  tickLine={false}
                  tickMargin={10}
                  axisLine={false}
                  tickFormatter={(month: string) =>
                    monthFormat.format(new Date(`${month}-01T00:00:00Z`))
                  }
                />
                <YAxis
                  width={36}
                  tickLine={false}
                  tickMargin={8}
                  axisLine={false}
                  allowDecimals={false}
                />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar
                  dataKey="count"
                  maxBarSize={48}
                  radius={[5, 5, 0, 0]}
                  isAnimationActive={false}
                >
                  {data.map(({ month }, index) => (
                    <Cell
                      key={month}
                      fill={
                        index === data.length - 1
                          ? 'var(--color-count)'
                          : 'var(--muted-foreground)'
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ChartContainer>
          )}
        </div>
      )}
    </section>
  )
}
