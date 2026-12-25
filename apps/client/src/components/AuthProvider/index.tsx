'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { accountPath } from '../../lib/auth-api'
import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { StorefrontAuthContext, useAuth } from '../../hooks/useAuth'
import { createAuthSession, type AuthState } from '../../lib/auth-session'

export default function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({
    status: 'loading',
    session: null,
  })
  const [auth] = useState(() => createAuthSession(setState))
  const { cancelRefresh, ...actions } = auth

  useEffect(() => {
    const refresh = () => void auth.refresh()
    function restore(event: PageTransitionEvent) {
      if (event.persisted) refresh()
    }
    refresh()
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', restore)
    return () => {
      cancelRefresh()
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pageshow', restore)
    }
  }, [auth, cancelRefresh])

  return (
    <StorefrontAuthContext.Provider value={{ ...state, ...actions }}>
      {children}
    </StorefrontAuthContext.Provider>
  )
}

export function SessionBoundary({
  children,
  requireFor,
}: {
  children: ReactNode
  requireFor?: string
}) {
  const { status, session } = useAuth()
  const router = useRouter()
  const login = accountPath('sign-in', requireFor)
  useEffect(() => {
    if (requireFor && status === 'anonymous') router.replace(login)
  }, [status, requireFor, router, login])
  if (requireFor && status === 'anonymous')
    return <Link href={login}>Sign in to continue</Link>
  if (requireFor && status === 'unavailable') return <SessionUnavailable />
  if (status !== 'loading')
    return (
      <Fragment key={requireFor ? session?.sessionId : undefined}>
        {children}
      </Fragment>
    )
  return (
    <div
      role="status"
      aria-label="Checking your session"
      className="mx-auto my-12 w-full max-w-sm space-y-5 motion-safe:animate-pulse"
    >
      <div className="h-7 w-2/3 rounded bg-gray-200" />
      <div className="h-11 rounded-lg bg-gray-100" />
      <div className="h-11 rounded-lg bg-gray-100" />
      <div className="h-11 rounded-lg bg-gray-200" />
    </div>
  )
}

export function SessionUnavailable() {
  const { refresh } = useAuth()
  return (
    <div role="alert" className="my-12 text-center">
      <p>We couldn’t check your session.</p>
      <button
        className="mt-4 cursor-pointer underline"
        onClick={() => void refresh()}
      >
        Try again
      </button>
    </div>
  )
}
