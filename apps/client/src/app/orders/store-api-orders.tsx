'use client'

import { storeApiUrl } from '@/lib/catalog-api'
import { useAuth } from '@/hooks/useAuth'
import { commerceOptions } from '@/lib/commerce'
import type { OrderListItem } from '@repo/types'
import { useEffect, useState } from 'react'
import { OrderHistory } from './order-history'

export function StoreApiOrders() {
  const { session, refresh } = useAuth()
  const sessionId = session?.sessionId
  const [orders, setOrders] = useState<OrderListItem[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    async function loadOrders() {
      try {
        if (!sessionId) return
        const response = await fetch(`${storeApiUrl}/user-orders`, {
          ...commerceOptions(sessionId),
          signal: controller.signal,
        })
        if (response.status === 401 && !controller.signal.aborted)
          void refresh()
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
  }, [sessionId, refresh])

  if (failed)
    return (
      <p role="alert">Unable to load orders. Refresh the page to try again.</p>
    )
  if (!orders) return <p role="status">Loading orders…</p>
  return <OrderHistory orders={orders} />
}
