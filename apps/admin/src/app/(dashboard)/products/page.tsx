'use client'

import { useAdminQuery } from '@/hooks/use-admin-api'
import { Skeleton } from '@/components/ui/skeleton'
import { DataTable } from './data-table'
import ProductsError from './error'

export default function ProductsPage() {
  const { data, isPending, isError, refetch } = useAdminQuery('/products/admin')
  if (isError) return <ProductsError reset={() => void refetch()} />

  return (
    <div>
      <div className="mb-8 rounded-md bg-secondary px-4 py-2">
        <h1 className="font-semibold">All Products</h1>
      </div>
      {isPending ? (
        <Skeleton
          role="status"
          aria-label="Loading products"
          className="h-64"
        />
      ) : (
        <DataTable data={data} />
      )}
    </div>
  )
}
