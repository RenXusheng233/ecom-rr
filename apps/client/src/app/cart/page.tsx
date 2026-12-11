import { isCatalogPreview, usesStoreApiCheckout } from '@/lib/catalog-api'
import { auth } from '@clerk/nextjs/server'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import CartCheckout from './cart-checkout'

export default async function CartPage() {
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

  if (usesStoreApiCheckout) {
    const { userId } = await auth()
    if (!userId) redirect('/sign-in?redirect_url=%2Fcart')
  }

  return <CartCheckout />
}
