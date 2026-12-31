import { StoreApiOrders } from './store-api-orders'

export default function OrdersPage() {
  return (
    <div className="space-y-5 pb-8">
      <h1 className="text-2xl font-semibold tracking-tight">
        Confirmed orders
      </h1>
      <StoreApiOrders />
    </div>
  )
}
