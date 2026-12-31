'use client'

import { useAuth } from '@/hooks/useAuth'
import Link from 'next/link'
import ProfileButton from '../ProfileButton'

export default function AccountMenu() {
  const { session, status, refresh } = useAuth()
  if (status === 'loading')
    return (
      <span
        aria-label="Checking session"
        role="status"
        className="h-5 w-14 rounded bg-gray-100 motion-safe:animate-pulse"
      />
    )
  if (status === 'unavailable')
    return (
      <button className="text-sm underline" onClick={() => void refresh()}>
        Retry sign-in
      </button>
    )
  return session ? (
    <ProfileButton accountId={session.account.id} />
  ) : (
    <Link href="/account/sign-in">Sign in</Link>
  )
}
