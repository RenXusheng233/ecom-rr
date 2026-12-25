'use client'

import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart'
import { Skeleton } from '@/components/ui/skeleton'
import type { AdminDashboardSummary } from '@repo/types/admin-dashboard'
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts'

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

const placeholderBarHeights = [36, 51, 43, 67, 49, 73, 59, 82]

export default function AppBarChart({
  data,
}: {
  data?: AdminDashboardSummary['monthlyOrders']
}) {
  return (
    <div>
      <h2 className="text-lg font-medium mb-6">Confirmed Orders by Month</h2>
      {data ? (
        <ChartContainer config={chartConfig} className="min-h-[200px] w-full">
          <BarChart accessibilityLayer data={data}>
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="month"
              tickLine={false}
              tickMargin={10}
              axisLine={false}
              tickFormatter={(month: string) =>
                monthFormat.format(new Date(`${month}-01T00:00:00Z`))
              }
            />
            <YAxis
              tickLine={false}
              tickMargin={10}
              axisLine={false}
              allowDecimals={false}
            />
            <ChartTooltip content={<ChartTooltipContent />} />
            <Bar dataKey="count" fill="var(--color-count)" radius={4} />
          </BarChart>
        </ChartContainer>
      ) : (
        <div
          aria-hidden="true"
          className="aspect-video min-h-[200px] w-full pb-6 pl-8 pr-2"
        >
          <div className="flex h-full items-end gap-3 border-b border-l border-border px-3">
            {placeholderBarHeights.map((height) => (
              <Skeleton
                key={height}
                className="min-w-0 flex-1 rounded-b-none bg-muted motion-reduce:animate-none"
                style={{ height: `${height}%` }}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
