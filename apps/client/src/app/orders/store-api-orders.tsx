'use client'

import { ordersApiUrl } from '@/lib/catalog-api'
import { useAuth } from '@clerk/nextjs'
import type { OrderListItem } from '@repo/types'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { OrderHistory } from './order-history'

export function StoreApiOrders() {
  const { isLoaded, isSignedIn, sessionId } = useAuth()

  if (!isLoaded) return <p role="status">Loading orders…</p>
  if (!isSignedIn) {
    return (
      <Link href="/sign-in?redirect_url=%2Forders">
        Sign in to see your orders
      </Link>
    )
  }
  return <CustomerOrders key={sessionId} />
}

function CustomerOrders() {
  const { getToken } = useAuth()
  const [orders, setOrders] = useState<OrderListItem[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    async function loadOrders() {
      try {
        const token = await getToken({ skipCache: true })
        if (!token) throw new Error('Authentication required')
        const response = await fetch(`${ordersApiUrl}/user-orders`, {
          cache: 'no-store',
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        })
        if (!response.ok) throw new Error('Orders request failed')
        const data: OrderListItem[] = await response.json()
        if (!Array.isArray(data)) throw new Error('Invalid orders response')
        if (!controller.signal.aborted) setOrders(data)
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      }
    }
    void loadOrders()
    return () => controller.abort()
  }, [getToken])

  if (failed)
    return (
      <p role="alert">Unable to load orders. Refresh the page to try again.</p>
    )
  if (!orders) return <p role="status">Loading orders…</p>
  return <OrderHistory orders={orders} />
}
