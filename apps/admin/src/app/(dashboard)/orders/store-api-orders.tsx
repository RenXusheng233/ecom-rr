'use client'

import { useAdminQuery } from '@/hooks/use-admin-api'
import { Skeleton } from '@/components/ui/skeleton'
import { columns } from './columns'
import { DataTable } from './data-table'

export function StoreApiOrders() {
  const orders = useAdminQuery('/orders')
  if (orders.isError) {
    return (
      <p role="alert">Unable to load orders. Refresh the page to try again.</p>
    )
  }
  if (orders.isPending)
    return (
      <Skeleton role="status" aria-label="Loading orders" className="h-64" />
    )
  return <DataTable columns={columns} data={orders.data} />
}
