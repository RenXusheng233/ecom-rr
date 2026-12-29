import BrandLink from '@/components/BrandLink'
import Link from 'next/link'

const link =
  'w-fit py-2 hover:underline underline-offset-4 focus-visible:outline-offset-4'

export default function Footer() {
  return (
    <footer className="mt-16 grid grid-cols-2 gap-6 rounded-lg bg-gray-800 p-6 text-sm text-gray-200 sm:grid-cols-[2fr_1fr_1fr] sm:p-8">
      <div className="col-span-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-white sm:col-span-1 sm:flex-col sm:items-start">
        <BrandLink />
        <p className="text-gray-300">© 2026 TrendRR</p>
      </div>
      <nav aria-label="Shop" className="flex flex-col">
        <h2 className="mb-2 font-semibold text-white">Shop</h2>
        <Link className={link} href="/products">
          All products
        </Link>
        <Link className={link} href="/cart" prefetch={false}>
          Shopping cart
        </Link>
      </nav>
      <nav aria-label="Account" className="flex flex-col">
        <h2 className="mb-2 font-semibold text-white">Account</h2>
        <Link className={link} href="/account" prefetch={false}>
          My account
        </Link>
        <Link className={link} href="/orders" prefetch={false}>
          My orders
        </Link>
      </nav>
    </footer>
  )
}
