'use client'

import { SessionUnavailable } from '@/components/AuthProvider'
import { useAuth } from '@/hooks/useAuth'
import { passwordChangeError, requestError } from '@/lib/account-form'
import { AuthError, type StorefrontSession } from '@/lib/auth-api'
import {
  ChevronRight,
  KeyRound,
  LockKeyhole,
  LogOut,
  ShoppingBag,
} from 'lucide-react'
import Link from 'next/link'
import { useState, type FormEvent } from 'react'
import AvatarPicker from './AvatarPicker'
import RecoveryCode from './RecoveryCode'
import { button, field, hint, title } from './styles'

const actionRow =
  'flex w-full cursor-pointer items-center gap-3 rounded-lg px-2 py-4 text-left font-medium outline-offset-2 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50'

export default function AccountPage() {
  const { session, status } = useAuth()
  const [changed, setChanged] = useState(false)
  if (status === 'unavailable') return <SessionUnavailable />
  if (!session)
    return (
      <section className="mx-auto max-w-sm">
        <h1 className={title}>
          {changed ? 'Password changed' : 'You’re signed out'}
        </h1>
        <p className={hint}>
          {changed
            ? 'You’ve been signed out on all devices. Sign in with your new password.'
            : 'Sign in to manage your account.'}
        </p>
        <Link className={button + ' mt-6'} href="/account/sign-in">
          Sign in
        </Link>
      </section>
    )
  return (
    <Settings
      key={session.sessionId}
      session={session}
      onChanged={() => setChanged(true)}
    />
  )
}

function Settings({
  session,
  onChanged,
}: {
  session: StorefrontSession
  onChanged: () => void
}) {
  const auth = useAuth()
  const [mode, setMode] = useState<'password' | 'code' | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const changing = mode === 'password'

  async function run(action: () => Promise<void>) {
    if (busy) return
    setError('')
    setBusy(true)
    try {
      await action()
    } catch (err) {
      setError(
        err instanceof AuthError &&
          ['INVALID_CREDENTIALS', 'INVALID_INPUT'].includes(err.code)
          ? 'Incorrect current password.'
          : requestError(err),
      )
    } finally {
      setBusy(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const currentPassword = String(data.get('currentPassword'))
    if (changing) {
      const newPassword = String(data.get('newPassword'))
      const invalid = passwordChangeError(
        currentPassword,
        newPassword,
        String(data.get('confirm')),
      )
      if (invalid) {
        setError(invalid)
        return
      }
      void run(async () => {
        await auth.changePassword({ currentPassword, newPassword })
        onChanged()
      })
    } else {
      void run(async () => {
        const issued = await auth.regenerateRecoveryCode({ currentPassword })
        setMode(null)
        setCode(issued.recoveryCode)
      })
    }
  }

  if (code)
    return (
      <div className="mx-auto max-w-sm">
        <RecoveryCode
          code={code}
          reason="replacement"
          clear={() => setCode('')}
        />
      </div>
    )
  const alert = error && (
    <p role="alert" className="text-sm text-red-700">
      {error}
    </p>
  )
  if (!mode)
    return (
      <section className="text-slate-900">
        <header className="mb-5 flex flex-wrap items-center justify-between gap-2 md:mb-8">
          <h1 className="text-3xl font-semibold tracking-tight">My account</h1>
          <button
            className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium text-slate-600 underline-offset-4 hover:underline"
            disabled={busy}
            onClick={() => void run(auth.logout)}
          >
            <LogOut aria-hidden="true" className="size-4" />
            {busy ? 'Signing out…' : 'Sign out'}
          </button>
        </header>
        {alert}
        <div className="grid gap-7 md:grid-cols-[20rem_1fr] md:gap-10 xl:grid-cols-[22rem_1fr] xl:gap-16">
          <AvatarPicker
            accountId={session.account.id}
            username={session.account.username}
          />
          <div className="md:py-3">
            <h2 className="mb-2 text-xl font-semibold tracking-tight">
              Orders
            </h2>
            <Link href="/orders" className={actionRow}>
              <ShoppingBag
                aria-hidden="true"
                className="size-5 shrink-0 text-slate-600"
              />
              <span>
                View order history
                <span className="mt-1 block text-sm font-normal text-slate-600">
                  Check payment and refund status
                </span>
              </span>
              <ChevronRight
                aria-hidden="true"
                className="ml-auto size-4 shrink-0"
              />
            </Link>
            <h2 className="mt-5 mb-2 border-t border-slate-200 pt-6 text-xl font-semibold tracking-tight">
              Security
            </h2>
            {session.account.role === 'CUSTOMER' ? (
              <>
                <button
                  className={actionRow}
                  disabled={busy}
                  onClick={() => {
                    setError('')
                    setMode('password')
                  }}
                >
                  <LockKeyhole
                    aria-hidden="true"
                    className="size-5 shrink-0 text-slate-600"
                  />
                  Change password
                  <ChevronRight
                    aria-hidden="true"
                    className="ml-auto size-4 shrink-0"
                  />
                </button>
                <button
                  className={actionRow}
                  disabled={busy}
                  onClick={() => {
                    setError('')
                    setMode('code')
                  }}
                >
                  <KeyRound
                    aria-hidden="true"
                    className="size-5 shrink-0 text-slate-600"
                  />
                  Replace recovery code
                  <ChevronRight
                    aria-hidden="true"
                    className="ml-auto size-4 shrink-0"
                  />
                </button>
              </>
            ) : (
              <p className={hint}>
                Administrator security settings are managed separately.
              </p>
            )}
          </div>
        </div>
      </section>
    )
  return (
    <section className="mx-auto max-w-sm">
      <h1 className={title}>
        {changing ? 'Change password' : 'Replace recovery code'}
      </h1>
      <p className={hint}>
        {changing
          ? 'Changing your password signs you out on all devices.'
          : 'Your old code will stop working immediately. Save the new code when it appears.'}
      </p>
      <form method="post" className="mt-6 space-y-4" onSubmit={submit}>
        <input
          type="hidden"
          autoComplete="username"
          name="username"
          value={session.account.username}
        />
        <label className="block text-sm font-medium">
          Current password
          <input
            className={field}
            name="currentPassword"
            type="password"
            required
            autoComplete="current-password"
          />
        </label>
        {changing && (
          <>
            <label className="block text-sm font-medium">
              New password
              <input
                className={field}
                name="newPassword"
                type="password"
                placeholder="8–128 characters"
                required
                autoComplete="new-password"
              />
            </label>
            <label className="block text-sm font-medium">
              Confirm new password
              <input
                className={field}
                name="confirm"
                type="password"
                required
                autoComplete="new-password"
              />
            </label>
          </>
        )}
        {alert}
        <button disabled={busy} className={button}>
          {busy
            ? 'Saving…'
            : changing
              ? 'Update password'
              : 'Generate new code'}
        </button>
        <button
          disabled={busy}
          type="button"
          className="w-full cursor-pointer py-2 text-sm font-medium"
          onClick={() => {
            setError('')
            setMode(null)
          }}
        >
          Cancel
        </button>
      </form>
    </section>
  )
}
