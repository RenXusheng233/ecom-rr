'use client'

import { accountPath } from '@/lib/auth-api'
import { useSearchParams } from 'next/navigation'
import { SessionUnavailable } from '@/components/AuthProvider'
import { useAuth } from '@/hooks/useAuth'
import { passwordResetError, recoveryError } from '@/lib/account-form'
import Link from 'next/link'
import { useState, type FormEvent } from 'react'
import RecoveryCode from '../RecoveryCode'
import { button, field, hint, title } from '../styles'

export default function ForgotPasswordPage() {
  const auth = useAuth()
  const destination = useSearchParams().get('redirect_url')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const data = new FormData(form)
    const input = {
      username: String(data.get('username')),
      recoveryCode: String(data.get('recoveryCode')),
      newPassword: String(data.get('newPassword')),
    }
    const invalid = passwordResetError(input, String(data.get('confirm')))
    if (invalid) {
      setError(invalid)
      return
    }
    setError('')
    setBusy(true)
    try {
      const issued = await auth.resetPassword(input)
      form.reset()
      setCode(issued.recoveryCode)
    } catch (err) {
      setError(recoveryError(err))
    } finally {
      setBusy(false)
    }
  }

  if (code)
    return <RecoveryCode reason="reset" code={code} clear={() => setCode('')} />
  if (auth.status === 'unavailable') return <SessionUnavailable />
  if (auth.session)
    return (
      <section>
        <h1 className={title}>You’re signed in</h1>
        <p className={hint}>To recover an account, sign out first.</p>
        <Link href="/account" className={button + ' mt-6'}>
          Go to My account
        </Link>
      </section>
    )
  return (
    <section>
      <h1 className={title}>Reset password</h1>
      <p className={hint}>
        Use your saved recovery code. A successful reset signs you out on all
        devices and gives you a new code.
      </p>
      <form method="post" onSubmit={submit} className="mt-6 space-y-4">
        <label className="block text-sm font-medium">
          Username
          <input
            className={field}
            name="username"
            required
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
          />
        </label>
        <label className="block text-sm font-medium">
          Recovery code
          <input
            className={field}
            name="recoveryCode"
            required
            autoComplete="off"
            type="password"
            spellCheck={false}
            placeholder="With or without hyphens"
          />
        </label>
        <label className="block text-sm font-medium">
          New password
          <input
            className={field}
            name="newPassword"
            type="password"
            required
            autoComplete="new-password"
            placeholder="8–128 characters"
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
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        <button className={button} disabled={busy}>
          {busy ? 'Resetting password…' : 'Reset password'}
        </button>
      </form>
      <Link
        href={accountPath('sign-in', destination)}
        className="mt-5 block text-center text-sm font-medium underline underline-offset-4"
      >
        Back to sign in
      </Link>
    </section>
  )
}
