import { SessionBoundary } from '@/components/AuthProvider'
import { StoreApiOrders } from './store-api-orders'

export default function OrdersPage() {
  return (
    <SessionBoundary requireFor="/orders">
      <StoreApiOrders />
    </SessionBoundary>
  )
}
