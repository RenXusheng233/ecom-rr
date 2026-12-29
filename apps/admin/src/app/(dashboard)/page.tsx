'use client'

import { CircleAlert } from 'lucide-react'
import Link from 'next/link'
import AppBarChart from '@/components/AppBarChart'
import CardList from '@/components/CardList'
import { Button } from '@/components/ui/button'
import { useAdminQuery } from '@/hooks/use-admin-api'
import { AdminRequestError } from '@/lib/admin-catalog-api'

const formatPrice = (amount: number, currency = 'USD') =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount)

export default function HomePage() {
  const { data, error, isError, isFetching, refetch } =
    useAdminQuery('/admin/dashboard')
  // Keep the previous results during outages, but hide them if access was rejected.
  const summary =
    error instanceof AdminRequestError && error.status < 500 ? undefined : data
  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">
          Store overview
        </h1>
        <Button asChild variant="outline" size="sm">
          <Link href="/payment-sync">
            <CircleAlert aria-hidden="true" />
            Payment Issues
          </Link>
        </Button>
      </div>
      {isError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 p-4 text-sm"
        >
          <p>
            {summary
              ? 'Refresh failed. Showing the last available data.'
              : 'Unable to load the dashboard.'}
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
            disabled={isFetching}
          >
            {isFetching ? 'Retrying…' : 'Try again'}
          </Button>
        </div>
      )}
      {(!isError || summary) && (
        <>
          {!summary && (
            <p className="sr-only" role="status">
              Loading dashboard…
            </p>
          )}
          <AppBarChart data={summary?.monthlyOrders} />
          <div className="grid gap-5 lg:grid-cols-2">
            <CardList
              title="Recent orders"
              href="/orders"
              emptyMessage="No confirmed orders yet."
              items={summary?.recentOrders.map(
                ({ id, amountTotal, currency }) => ({
                  id,
                  name: id,
                  price: formatPrice(amountTotal / 100, currency),
                }),
              )}
            />
            <CardList
              title="Recent products"
              href="/products"
              emptyMessage="No active products yet."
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
        </>
      )}
    </div>
  )
}
