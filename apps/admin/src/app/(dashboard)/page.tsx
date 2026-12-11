'use client'

import AppAreaChart from '@/components/AppAreaChart'
import AppBarChart from '@/components/AppBarChart'
import AppPieChart from '@/components/AppPieChart'
import CardList from '@/components/CardList'
import TodoList from '@/components/TodoList'
import { adminStoreApiUrl } from '@/lib/admin-catalog-api'
import { useAuth } from '@clerk/nextjs'
import type { AdminDashboardSummary } from '@repo/types/admin-dashboard'
import { useQuery } from '@tanstack/react-query'

const formatPrice = (amount: number, currency = 'USD') =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount)

export default function HomePage() {
  const { getToken, isLoaded, isSignedIn, sessionId } = useAuth()
  const dashboard = useQuery({
    queryKey: ['store-api-dashboard', sessionId],
    enabled: Boolean(isSignedIn),
    retry: false,
    queryFn: async ({ signal }): Promise<AdminDashboardSummary> => {
      const token = await getToken({ skipCache: true })
      if (!token) throw new Error('Authentication required')
      const response = await fetch(`${adminStoreApiUrl}/admin/dashboard`, {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
        signal,
      })
      if (!response.ok) throw new Error('Dashboard request failed')
      return response.json()
    },
  })

  if (isLoaded && (!isSignedIn || dashboard.isError)) {
    return (
      <p role="alert">
        Unable to load the dashboard. Refresh the page to try again.
      </p>
    )
  }
  const summary = isLoaded ? dashboard.data : undefined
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
