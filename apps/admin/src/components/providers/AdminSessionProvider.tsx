'use client'

import { createContext, useContext, useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'react-toastify'
import { adminAuth, type AdminSession } from '@/lib/admin-auth'
import { Button } from '../ui/button'
import { Skeleton } from '../ui/skeleton'

const AdminContext = createContext<{
  session: AdminSession
  signOut: () => Promise<void>
  signingOut: boolean
} | null>(null)

export function useAdminSession() {
  const value = useContext(AdminContext)
  if (!value) throw new Error('Admin session required')
  return value
}

export function AdminSessionProvider({
  children,
}: {
  children: React.ReactNode
}) {
  const [signingOut, setSigningOut] = useState(false)
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ['admin-session'],
    queryFn: ({ signal }) => adminAuth.current(signal),
    retry: false,
    refetchOnWindowFocus: 'always',
    refetchInterval: 60_000,
  })

  useEffect(() => {
    if (data === null && !signingOut)
      window.location.replace('/sign-in?reason=expired')
  }, [data, signingOut])

  useEffect(() => {
    function restored(event: PageTransitionEvent) {
      if (event.persisted) void refetch()
    }
    window.addEventListener('pageshow', restored)
    return () => window.removeEventListener('pageshow', restored)
  }, [refetch])

  async function signOut() {
    if (signingOut) return
    setSigningOut(true)
    try {
      await adminAuth.logout()
      window.location.replace('/sign-in')
    } catch {
      setSigningOut(false)
      toast.error('Could not sign out. Check your connection and try again.')
    }
  }

  if (isError) {
    return (
      <main className="grid min-h-dvh place-content-center gap-4 p-6 text-center">
        <p role="alert">Unable to verify your admin session.</p>
        <Button disabled={isFetching} onClick={() => void refetch()}>
          Try again
        </Button>
      </main>
    )
  }

  if (!data) {
    return (
      <div className="space-y-6 p-6" role="status">
        <span className="sr-only">Checking admin access…</span>
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-64 w-full max-w-2xl" />
      </div>
    )
  }

  return (
    <AdminContext.Provider
      key={data.sessionId}
      value={{ session: data, signOut, signingOut }}
    >
      {children}
    </AdminContext.Provider>
  )
}
