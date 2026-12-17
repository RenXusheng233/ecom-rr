'use client'

import { SessionUnavailable } from '@/components/AuthProvider'
import { useAuth } from '@/hooks/useAuth'
import { credentialError, requestError } from '@/lib/account-form'
import { ArrowRight, Eye, EyeOff } from 'lucide-react'
import Link from 'next/link'
import { accountPath, storefrontReturnPath } from '@/lib/auth-api'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useState, type FormEvent } from 'react'
import { title, hint, field, button } from './styles'
import RecoveryCode from './RecoveryCode'

export default function AccountForm({ mode }: { mode: 'sign-in' | 'sign-up' }) {
  const router = useRouter()
  const destination = useSearchParams().get('redirect_url')
  const returnTo = destination ? storefrontReturnPath(destination) : '/account'
  const signup = mode === 'sign-up'
  const auth = useAuth()
  const [code, setCode] = useState('')
  const [visible, setVisible] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (auth.session && !code) router.replace(returnTo)
  }, [auth.session, code, router, returnTo])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const data = new FormData(form)
    const username = String(data.get('username'))
    const password = String(data.get('password'))
    const invalid = credentialError(
      username,
      password,
      signup ? String(data.get('confirm')) : undefined,
    )
    if (invalid) {
      setError(invalid)
      return
    }
    setError('')
    setBusy(true)
    try {
      if (signup) {
        const issued = await auth.register({ username, password })
        form.reset()
        setCode(issued.recoveryCode)
      } else {
        await auth.login({ username, password })
      }
    } catch (err) {
      setError(requestError(err))
    } finally {
      setBusy(false)
    }
  }

  if (code) return <RecoveryCode code={code} clear={() => setCode('')} />
  if (auth.status === 'unavailable') return <SessionUnavailable />
  if (auth.session) return <p role="status">Opening your account…</p>

  return (
    <section>
      <h1 className={title}>
        {signup ? 'Create your account' : 'Welcome back'}
      </h1>
      <p className={hint}>
        {signup
          ? 'Choose a username and password. No email needed.'
          : 'Sign in to your TrendRR account.'}
      </p>
      <form method="post" onSubmit={submit} className="mt-7 space-y-5">
        <label className="block text-sm font-medium">
          Username
          <input
            name="username"
            required
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            className={field}
            placeholder="Your username"
          />
          {signup && (
            <span className="mt-1.5 block text-xs leading-5 font-normal text-slate-600">
              4–30 letters, numbers, underscores or hyphens
            </span>
          )}
        </label>
        <div className="relative">
          <label htmlFor="password" className="block text-sm font-medium">
            Password
          </label>
          <input
            id="password"
            name="password"
            required
            autoComplete={signup ? 'new-password' : 'current-password'}
            type={visible ? 'text' : 'password'}
            placeholder={signup ? '8–128 characters' : 'Your password'}
            className={field + ' pr-12'}
          />
          <button
            type="button"
            aria-label={visible ? 'Hide password' : 'Show password'}
            className="absolute right-0 bottom-0 grid size-12 cursor-pointer place-items-center text-slate-600"
            onClick={() => setVisible(!visible)}
          >
            {visible ? <EyeOff size={19} /> : <Eye size={19} />}
          </button>
        </div>
        {signup && (
          <label className="block text-sm font-medium">
            Confirm password
            <input
              name="confirm"
              type="password"
              required
              autoComplete="new-password"
              className={field}
              placeholder="Repeat your password"
            />
          </label>
        )}
        {!signup && (
          <Link
            href={accountPath('forgot-password', destination)}
            className="block text-right text-sm font-medium underline underline-offset-4"
          >
            Forgot password?
          </Link>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        <button disabled={busy} className={button}>
          {busy
            ? signup
              ? 'Creating account…'
              : 'Signing in…'
            : signup
              ? 'Create account'
              : 'Sign in'}
          <ArrowRight size={18} />
        </button>
      </form>
      <p className="mt-6 text-center text-sm text-slate-600">
        {signup ? 'Already have an account? ' : 'New to TrendRR? '}
        <Link
          className="font-semibold text-slate-900 underline underline-offset-4"
          href={accountPath(signup ? 'sign-in' : 'sign-up', destination)}
        >
          {signup ? 'Sign in' : 'Create an account'}
        </Link>
      </p>
    </section>
  )
}
