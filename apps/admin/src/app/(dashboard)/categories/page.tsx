'use client'

import { useAdminQuery } from '@/hooks/use-admin-api'
import CreateCatalogItem from '@/components/CreateCatalogItem'
import { Skeleton } from '@/components/ui/skeleton'
import { DataTable } from './data-table'
import CategoriesError from './error'

export default function CategoriesPage() {
  const { data, isPending, isError, refetch } =
    useAdminQuery('/categories/admin')
  if (isError) return <CategoriesError reset={() => void refetch()} />

  return (
    <div className="space-y-5 pb-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Categories</h1>
        <CreateCatalogItem item="category" />
      </header>
      <p className="max-w-2xl text-sm text-muted-foreground">
        Only categories with active products appear in the storefront. Move all
        products, including archived ones, before deleting a category.
      </p>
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
