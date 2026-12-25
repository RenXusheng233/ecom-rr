import { StoreApiOrders } from './store-api-orders'

export default function OrdersPage() {
  return (
    <div>
      <div className="mb-8 px-4 py-2 bg-secondary rounded-md">
        <h1 className="font-semibold">Confirmed Orders</h1>
      </div>
      <StoreApiOrders />
    </div>
  )
}
