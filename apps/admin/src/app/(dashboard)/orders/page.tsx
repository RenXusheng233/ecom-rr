import { auth } from '@clerk/nextjs/server'
import type { OrderListItem } from '@repo/types'
import { usesStoreApiOrders } from '@/lib/admin-catalog-api'
import { columns } from './columns'
import { DataTable } from './data-table'
import { StoreApiOrders } from './store-api-orders'

const getData = async (): Promise<OrderListItem[] | null> => {
  try {
    const { getToken } = await auth()
    const token = await getToken()
    if (!token) return null
    const res = await fetch(
      `${process.env.NEXT_PUBLIC_ORDER_SERVICE_URL}/orders`,
      {
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    )
    if (!res.ok) return null
    const data: OrderListItem[] = await res.json()
    return Array.isArray(data) ? data : null
  } catch {
    return null
  }
}

const OrdersPage = async () => {
  const data = usesStoreApiOrders ? null : await getData()

  return (
    <div className="">
      <div className="mb-8 px-4 py-2 bg-secondary rounded-md">
        <h1 className="font-semibold">
          {usesStoreApiOrders ? 'Confirmed Orders' : 'All Orders'}
        </h1>
      </div>
      {usesStoreApiOrders ? (
        <StoreApiOrders />
      ) : data ? (
        <DataTable columns={columns} data={data} />
      ) : (
        <p role="alert">
          Unable to load orders. Refresh the page to try again.
        </p>
      )}
    </div>
  )
}

export default OrdersPage
