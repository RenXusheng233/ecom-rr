'use client'

import { useAdminQuery } from '@/hooks/use-admin-api'
import CreateCatalogItem from '@/components/CreateCatalogItem'
import { Skeleton } from '@/components/ui/skeleton'
import { DataTable } from './data-table'
import ProductsError from './error'

export default function ProductsPage() {
  const { data, isPending, isError, refetch } = useAdminQuery('/products/admin')
  if (isError) return <ProductsError reset={() => void refetch()} />

  return (
    <div className="space-y-5 pb-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Products</h1>
        <CreateCatalogItem item="product" />
      </header>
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
