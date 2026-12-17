'use client'

import AppAreaChart from '@/components/AppAreaChart'
import AppBarChart from '@/components/AppBarChart'
import AppPieChart from '@/components/AppPieChart'
import CardList from '@/components/CardList'
import TodoList from '@/components/TodoList'
import { useAdminQuery } from '@/hooks/use-admin-api'

const formatPrice = (amount: number, currency = 'USD') =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount)

export default function HomePage() {
  const dashboard = useAdminQuery('/admin/dashboard')

  if (dashboard.isError) {
    return (
      <p role="alert">
        Unable to load the dashboard. Refresh the page to try again.
      </p>
    )
  }
  const summary = dashboard.data
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-4 gap-4">
      {!summary && (
        <p className="sr-only" role="status">
          Loading dashboard…
        </p>
      )}
      <div className="bg-primary-foreground p-4 rounded-lg lg:col-span-2 xl:col-span-1 2xl:col-span-2">
        <AppBarChart data={summary?.monthlyOrders} />
      </div>
      <div className="bg-primary-foreground p-4 rounded-lg">
        <CardList
          title="Recent Orders"
          emptyMessage="No confirmed orders yet."
          items={summary?.recentOrders.map(({ id, amountTotal, currency }) => ({
            id,
            name: id,
            price: formatPrice(amountTotal / 100, currency),
          }))}
        />
      </div>
      <div className="bg-primary-foreground flex min-w-0 p-4 rounded-lg">
        <AppPieChart />
      </div>
      <div className="bg-primary-foreground h-[520px] min-w-0 p-4 rounded-lg">
        <TodoList />
      </div>
      <div className="bg-primary-foreground h-[520px] min-w-0 p-4 rounded-lg lg:col-span-2 xl:col-span-1 2xl:col-span-2">
        <AppAreaChart />
      </div>
      <div className="bg-primary-foreground p-4 rounded-lg">
        <CardList
          title="Recent Products"
          emptyMessage="No active products yet."
          showImagePlaceholder
          items={summary?.recentProducts.map(
            ({ id, name, price, imageUrl }) => ({
              id,
              name,
              price: formatPrice(price),
              imageUrl,
            }),
          )}
        />
      </div>
    </div>
  )
}
