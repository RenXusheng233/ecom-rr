import { isCatalogPreview } from '@/lib/catalog-api'
import Link from 'next/link'
import CartCheckout from './cart-checkout'

export default function CartPage() {
  if (isCatalogPreview) {
    return (
      <div className="flex flex-col items-center gap-4 py-12 text-center">
        <h1 className="text-2xl font-medium">Checkout unavailable</h1>
        <p>This preview is for browsing the Store API catalog.</p>
        <Link href="/products" className="underline underline-offset-4">
          Browse products
        </Link>
      </div>
    )
  }

  return <CartCheckout />
}
