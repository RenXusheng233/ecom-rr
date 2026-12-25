import { accountPath } from '@/lib/auth-api'
import { useSearchParams } from 'next/navigation'
import { ArrowRight, Check, Copy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { title, hint, button } from './styles'

export default function RecoveryCode({
  code,
  clear,
  reason = 'registration',
}: {
  code: string
  clear: () => void
  reason?: 'registration' | 'replacement' | 'reset'
}) {
  const destination = useSearchParams().get('redirect_url')
  const replacement = reason === 'replacement'
  useEffect(() => {
    window.addEventListener('pagehide', clear)
    return () => window.removeEventListener('pagehide', clear)
  }, [clear])

  const [saved, setSaved] = useState(false)
  const [feedback, setFeedback] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setFeedback('Copied')
    } catch {
      setFeedback('Select the code and copy it manually.')
    }
  }
  return (
    <section aria-live="polite">
      <h1 className={title}>Save your recovery code</h1>
      <p className={hint}>
        {reason === 'reset'
          ? 'Password reset. You’ve been signed out on all devices and your previous code no longer works.'
          : replacement
            ? 'Your previous code no longer works.'
            : 'Your account is ready.'}{' '}
        Keep this code somewhere safe. You’ll need it if you forget your
        password. You won’t see this code again after you leave.
      </p>
      <div className="my-6 rounded-lg bg-slate-50 p-5 text-center">
        <code className="mx-auto block max-w-[20ch] text-lg leading-8 font-semibold tracking-wide select-all">
          {code}
        </code>
        <button
          type="button"
          onClick={copy}
          className="mt-3 inline-flex cursor-pointer items-center gap-2 text-sm font-medium"
        >
          {feedback === 'Copied' ? <Check size={16} /> : <Copy size={16} />}{' '}
          {feedback || 'Copy code'}
        </button>
      </div>
      <label className="mb-6 flex items-center gap-3 text-sm">
        <input
          type="checkbox"
          checked={saved}
          onChange={(e) => setSaved(e.target.checked)}
          className="size-4 accent-slate-900"
        />
        I’ve saved my recovery code
      </label>

      <button
        type="button"
        className={button}
        disabled={!saved}
        onClick={
          replacement
            ? clear
            : () => window.location.replace(accountPath('sign-in', destination))
        }
      >
        {replacement ? 'Back to account' : 'Continue to sign in'}{' '}
        <ArrowRight size={18} />
      </button>
    </section>
  )
}
