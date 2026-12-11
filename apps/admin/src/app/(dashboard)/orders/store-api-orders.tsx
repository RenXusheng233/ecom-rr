'use client'

import { adminCatalogApiUrl } from '@/lib/admin-catalog-api'
import { useAuth } from '@clerk/nextjs'
import type { OrderListItem } from '@repo/types'
import { useQuery } from '@tanstack/react-query'
import { columns } from './columns'
import { DataTable } from './data-table'

export function StoreApiOrders() {
  const { getToken, isLoaded, isSignedIn, sessionId } = useAuth()
  const orders = useQuery({
    queryKey: ['store-api-orders', sessionId],
    enabled: Boolean(isSignedIn),
    retry: false,
    queryFn: async ({ signal }): Promise<OrderListItem[]> => {
      const token = await getToken({ skipCache: true })
      if (!token) throw new Error('Authentication required')
      const url = adminCatalogApiUrl?.replace(/\/+$/, '')
      const response = await fetch(`${url}/orders`, {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
        signal,
      })
      if (!response.ok) throw new Error('Orders request failed')
      const data: OrderListItem[] = await response.json()
      if (!Array.isArray(data)) throw new Error('Invalid orders response')
      return data
    },
  })

  if (!isLoaded) return <p role="status">Loading orders…</p>
  if (!isSignedIn || orders.isError) {
    return (
      <p role="alert">Unable to load orders. Refresh the page to try again.</p>
    )
  }
  if (orders.isPending) return <p role="status">Loading orders…</p>
  return <DataTable columns={columns} data={orders.data} />
}
