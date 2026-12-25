'use client'

import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { adminAuth, AdminAuthError } from '@/lib/admin-auth'

export default function SignInForm() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const data = new FormData(event.currentTarget)
    setError('')
    setBusy(true)
    try {
      await adminAuth.login({
        username: String(data.get('username')),
        password: String(data.get('password')),
      })
      window.location.replace('/')
    } catch (error) {
      setBusy(false)
      if (
        error instanceof AdminAuthError &&
        error.code === 'INVALID_CREDENTIALS'
      ) {
        setError('Check your admin username and password and try again.')
      } else if (error instanceof AdminAuthError && error.status === 429) {
        setError('Too many attempts. Wait a minute and try again.')
      } else {
        setError('Unable to sign in. Check your connection and try again.')
      }
    }
  }

  return (
    <form method="post" onSubmit={signIn} className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor="username">Username</Label>
        <Input
          id="username"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          className="h-10"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className="h-10"
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy} className="h-10 w-full">
        {busy ? 'Signing in…' : 'Sign in'}
      </Button>
    </form>
  )
}
