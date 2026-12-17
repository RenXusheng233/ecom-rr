'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  AdminCategoryType,
  AdminOrderListItem,
  AdminProductType,
} from '@repo/types'
import type { AdminAccount, AdminAccountPage } from '@repo/types/admin-account'
import type { AdminDashboardSummary } from '@repo/types/admin-dashboard'
import type { AdminPaymentIssue } from '@repo/types/admin-payment-issues'
import { useAdminSession } from '@/components/providers/AdminSessionProvider'
import {
  adminRequest,
  AdminRequestError,
  type AdminWrite,
} from '@/lib/admin-catalog-api'

type AdminData = {
  [path: `/admin/accounts?${string}`]: AdminAccountPage
  [path: `/admin/accounts/${string}`]: AdminAccount
  '/admin/dashboard': AdminDashboardSummary
  '/categories/admin': AdminCategoryType[]
  '/products/admin': AdminProductType[]
  '/orders': AdminOrderListItem[]
  '/admin/payment-issues': AdminPaymentIssue[]
}

export function useAdminRequest() {
  const queryClient = useQueryClient()
  return async (...args: Parameters<typeof adminRequest>) => {
    try {
      return await adminRequest(...args)
    } catch (error) {
      if (error instanceof AdminRequestError && error.status === 401) {
        // Check the current cookie before redirecting. Another tab may have signed in.
        void queryClient.invalidateQueries({ queryKey: ['admin-session'] })
      }
      throw error
    }
  }
}

export function useAdminQuery<Path extends keyof AdminData>(path: Path) {
  const { session } = useAdminSession()
  const request = useAdminRequest()
  const accounts = path.startsWith('/admin/accounts')
  const group = accounts
    ? 'accounts'
    : path === '/orders' || path === '/admin/payment-issues'
      ? 'orders'
      : 'catalog'
  return useQuery({
    queryKey: ['admin', session.sessionId, group, path],
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }): Promise<AdminData[Path]> => {
      const response = await request(path, { signal })
      const data = await response.json()
      if (!accounts && path !== '/admin/dashboard' && !Array.isArray(data)) {
        throw new Error('Expected a list from Store API.')
      }
      return data
    },
  })
}

export function useCatalogWrite() {
  const { session } = useAdminSession()
  const request = useAdminRequest()
  const queryClient = useQueryClient()
  return async (path: `/${string}`, options: AdminWrite) => {
    // Category counts, product labels and dashboard previews can all change together.
    const refresh = () =>
      queryClient.invalidateQueries({
        queryKey: ['admin', session.sessionId, 'catalog'],
      })
    try {
      await request(path, options)
    } catch (error) {
      if (error instanceof AdminRequestError && error.status === 409)
        await refresh()
      throw error
    }
    await refresh()
  }
}
