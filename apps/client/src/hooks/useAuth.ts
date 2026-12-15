'use client'

import { createContext, useContext } from 'react'
import type { AuthState, createAuthSession } from '../lib/auth-session'

type StorefrontAuth = AuthState &
  Omit<ReturnType<typeof createAuthSession>, 'cancelRefresh'>

export const StorefrontAuthContext = createContext<StorefrontAuth | null>(null)

export function useAuth() {
  const auth = useContext(StorefrontAuthContext)
  if (!auth) throw new Error('useAuth requires a storefront AuthProvider')
  return auth
}
