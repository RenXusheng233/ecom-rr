export type AdminDashboardSummary = {
  totals: {
    customers: number
    activeProducts: number
    categories: number
    confirmedOrders: number
  }
  paymentIssues: {
    overdue: number
    needsReview: number
  }
  monthlyOrders: { month: string; count: number }[]
  recentOrders: { id: string; amountTotal: number; currency: string }[]
  recentProducts: {
    id: number
    name: string
    price: number
    imageUrl: string | null
  }[]
}
