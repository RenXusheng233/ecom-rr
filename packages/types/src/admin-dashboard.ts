export type AdminDashboardSummary = {
  monthlyOrders: { month: string; count: number }[]
  recentOrders: { id: string; amountTotal: number; currency: string }[]
  recentProducts: {
    id: number
    name: string
    price: number
    imageUrl: string | null
  }[]
}
