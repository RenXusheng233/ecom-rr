import { SessionBoundary } from '@/components/AuthProvider'
import Image from 'next/image'
import { Suspense, type ReactNode } from 'react'

export default function AccountLayout({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto my-10 grid max-w-5xl items-center gap-12 md:my-14 md:grid-cols-2 lg:gap-20">
      <div
        aria-hidden="true"
        className="relative hidden h-[580px] overflow-hidden rounded-xl bg-[#d5e3f1] md:block"
      >
        <div className="absolute inset-x-0 top-6 z-10 text-center text-[clamp(3.5rem,7.4vw,6rem)] leading-none font-bold tracking-[-0.08em] text-white">
          TRENDRR.
        </div>
        <Image
          src="/products/8b.png"
          alt=""
          fill
          sizes="480px"
          className="translate-y-20 mask-t-from-95% object-cover object-top mix-blend-multiply"
        />
      </div>
      <div className="mx-auto w-full max-w-sm md:pr-4">
        <Suspense fallback={null}>
          <SessionBoundary>{children}</SessionBoundary>
        </Suspense>
      </div>
    </main>
  )
}
