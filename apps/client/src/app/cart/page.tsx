import { stripeTestPublishableKey } from '@/lib/catalog-api'
import { SessionBoundary } from '@/components/AuthProvider'
import Link from 'next/link'
import CartCheckout from './cart-checkout'

export default function CartPage() {
  if (!stripeTestPublishableKey) {
    return (
      <div className="flex flex-col items-center gap-4 py-12 text-center">
        <h1 className="text-2xl font-medium">Checkout unavailable</h1>
        <p>Stripe test checkout is currently unavailable.</p>
        <Link href="/products" className="underline underline-offset-4">
          Browse products
        </Link>
      </div>
    )
  }

  return (
    <SessionBoundary requireFor="/cart">
      <CartCheckout />
    </SessionBoundary>
  )
}
