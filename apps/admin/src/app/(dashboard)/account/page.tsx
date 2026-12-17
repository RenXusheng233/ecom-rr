'use client'

import { useState, type FormEvent } from 'react'
import { useAdminSession } from '@/components/providers/AdminSessionProvider'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { adminAuth, AdminAuthError } from '@/lib/admin-auth'

export default function AccountPage() {
  const { session, signingOut } = useAdminSession()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || signingOut) return
    const data = new FormData(event.currentTarget)
    const currentPassword = String(data.get('currentPassword'))
    const newPassword = String(data.get('newPassword'))
    if (newPassword !== data.get('confirm')) {
      setError('The new passwords do not match.')
      return
    }
    if (newPassword === currentPassword) {
      setError('Choose a password different from your current password.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await adminAuth.changePassword({ currentPassword, newPassword })
      window.location.replace('/sign-in?reason=changed')
    } catch (error) {
      setBusy(false)
      if (error instanceof AdminAuthError) {
        switch (error.code) {
          case 'INVALID_SESSION':
            window.location.replace('/sign-in?reason=expired')
            return
          case 'INVALID_CREDENTIALS':
            setError('Check your current password and try again.')
            return
          case 'INVALID_PASSWORD_CHANGE':
            setError('Use 8 to 128 characters for each password.')
            return
          case 'LOGIN_RATE_LIMITED':
            setError('Too many attempts. Wait a minute and try again.')
            return
        }
      }
      setError(
        'Could not confirm the password change. Check your connection and sign in again.',
      )
    }
  }

  return (
    <section className="mx-auto max-w-xl space-y-6 py-6 sm:py-12">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">My account</h1>
        <p className="break-words text-sm text-muted-foreground">
          Signed in as{' '}
          <strong className="text-foreground">
            {session.account.username}
          </strong>
        </p>
      </header>
      <form
        method="post"
        onSubmit={changePassword}
        className="space-y-5 rounded-xl border bg-card p-5 sm:p-7"
      >
        <div>
          <h2 className="text-lg font-semibold">Change password</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Changing your password signs you out on all devices.
          </p>
        </div>
        <input
          type="hidden"
          autoComplete="username"
          name="username"
          value={session.account.username}
        />
        <div className="space-y-2">
          <Label htmlFor="currentPassword">Current password</Label>
          <Input
            id="currentPassword"
            name="currentPassword"
            type="password"
            autoComplete="current-password"
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="newPassword">New password</Label>
          <Input
            id="newPassword"
            name="newPassword"
            type="password"
            autoComplete="new-password"
            aria-describedby="password-hint"
            required
          />
          <p id="password-hint" className="text-sm text-muted-foreground">
            Use 8 to 128 characters.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="confirm">Confirm new password</Label>
          <Input
            id="confirm"
            name="confirm"
            type="password"
            autoComplete="new-password"
            required
          />
        </div>
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" disabled={busy || signingOut}>
          {busy ? 'Updating…' : 'Update password'}
        </Button>
      </form>
    </section>
  )
}
