import { auth } from '@clerk/nextjs/server'
import { ordersApiUrl, usesStoreApiCheckout } from '@/lib/catalog-api'
import type { OrderListItem } from '@repo/types'
import { redirect } from 'next/navigation'
import { OrderHistory } from './order-history'
import { StoreApiOrders } from './store-api-orders'

const fetchOrders = async () => {
  const { userId, getToken } = await auth()
  if (!userId) redirect('/sign-in?redirect_url=%2Forders')
  const token = await getToken()
  if (!token) redirect('/sign-in?redirect_url=%2Forders')

  const res = await fetch(`${ordersApiUrl}/user-orders`, {
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })

  if (res.status === 401 || res.status === 403) {
    redirect('/sign-in?redirect_url=%2Forders')
  }
  if (!res.ok) throw new Error('Failed to load orders')
  const orders: OrderListItem[] = await res.json()
  if (!Array.isArray(orders)) throw new Error('Invalid orders response')
  return orders
}

export default async function OrdersPage() {
  if (usesStoreApiCheckout) return <StoreApiOrders />

  return <OrderHistory orders={await fetchOrders()} />
}
