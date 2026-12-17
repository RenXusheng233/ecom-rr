'use client'

import { useAdminQuery } from '@/hooks/use-admin-api'
import { Skeleton } from '@/components/ui/skeleton'
import { DataTable } from './data-table'
import CategoriesError from './error'

export default function CategoriesPage() {
  const { data, isPending, isError, refetch } =
    useAdminQuery('/categories/admin')
  if (isError) return <CategoriesError reset={() => void refetch()} />

  return (
    <div>
      <div className="mb-8 rounded-md bg-secondary px-4 py-2">
        <h1 className="font-semibold">All Categories</h1>
      </div>
      {isPending ? (
        <Skeleton
          role="status"
          aria-label="Loading categories"
          className="h-64"
        />
      ) : (
        <DataTable data={data} />
      )}
    </div>
  )
}
