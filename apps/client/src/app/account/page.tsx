'use client'

import { SessionUnavailable } from '@/components/AuthProvider'
import { useAuth } from '@/hooks/useAuth'
import { passwordChangeError, requestError } from '@/lib/account-form'
import { AuthError, type StorefrontSession } from '@/lib/auth-api'
import Link from 'next/link'
import { useState, type FormEvent } from 'react'
import RecoveryCode from './RecoveryCode'
import { button, field, hint, title } from './styles'

export default function AccountPage() {
  const { session, status } = useAuth()
  const [changed, setChanged] = useState(false)
  if (status === 'unavailable') return <SessionUnavailable />
  if (!session)
    return (
      <section>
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
      <RecoveryCode
        code={code}
        reason="replacement"
        clear={() => setCode('')}
      />
    )
  const alert = error && (
    <p role="alert" className="text-sm text-red-700">
      {error}
    </p>
  )
  if (!mode)
    return (
      <section>
        <h1 className={title}>My account</h1>
        <p className={hint}>
          Signed in as{' '}
          <strong className="break-all">{session.account.username}</strong>
        </p>
        <div className="mt-7 space-y-4">
          <Link
            href="/orders"
            className="block rounded-lg border border-slate-300 py-3 text-center font-medium hover:bg-slate-50"
          >
            My orders
          </Link>
          {session.account.role === 'CUSTOMER' ? (
            <>
              <button
                className={button}
                disabled={busy}
                onClick={() => {
                  setError('')
                  setMode('password')
                }}
              >
                Change password
              </button>
              <button
                className="w-full cursor-pointer rounded-lg border border-slate-300 py-3 font-medium hover:bg-slate-50"
                disabled={busy}
                onClick={() => {
                  setError('')
                  setMode('code')
                }}
              >
                Replace recovery code
              </button>
            </>
          ) : (
            <p>Administrator security settings are managed separately.</p>
          )}
          {alert}
          <button
            className="w-full cursor-pointer py-2 text-sm font-medium underline underline-offset-4"
            disabled={busy}
            onClick={() => void run(auth.logout)}
          >
            Sign out
          </button>
        </div>
      </section>
    )
  return (
    <section>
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
