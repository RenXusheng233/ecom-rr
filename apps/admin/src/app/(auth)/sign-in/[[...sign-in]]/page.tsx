import Image from 'next/image'
import SignInForm from './SignInForm'

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string }>
}) {
  const { reason } = await searchParams
  return (
    <main className="grid min-h-dvh place-items-center bg-muted/40 px-5 py-12">
      <section className="w-full max-w-[26rem] rounded-xl border bg-card p-6 shadow-sm sm:p-9">
        <div className="mb-8 flex items-center gap-2 text-sm font-semibold">
          <Image src="/logo.svg" width={26} height={24} alt="" />
          RR Dev
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">Admin sign in</h1>
        <p className="mt-2 mb-6 text-sm text-muted-foreground" role="status">
          {reason === 'changed'
            ? 'Password updated. Sign in with your new password.'
            : reason === 'expired'
              ? 'Your session ended. Sign in again to continue.'
              : 'Use your administrator account to continue.'}
        </p>
        <SignInForm />
      </section>
    </main>
  )
}
