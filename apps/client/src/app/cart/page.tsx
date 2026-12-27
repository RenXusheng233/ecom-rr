import { stripeTestPublishableKey } from '@/lib/catalog-api'
import { buyNowPath, directPurchase, type CartParams } from '@/lib/buy-now'
import CatalogUnavailable from '@/components/CatalogUnavailable'
import { fetchProduct, fetchProducts } from '@/lib/product'
import { SessionBoundary } from '@/components/AuthProvider'
import Link from 'next/link'
import CartCheckout from './cart-checkout'

export default async function CartPage({
  searchParams,
}: {
  searchParams: Promise<CartParams>
}) {
  const params = await searchParams
  const direct = ['buy', 'size', 'color', 'quantity'].some(
    (key) => key in params,
  )
  const item =
    direct && stripeTestPublishableKey
      ? await directPurchase(params, fetchProduct).catch(() => undefined)
      : null
  if (item === undefined) return <CatalogUnavailable />
  if (!stripeTestPublishableKey || (direct && !item)) {
    return (
      <div className="flex flex-col items-center gap-4 py-12 text-center">
        <h1 className="text-2xl font-medium">Checkout unavailable</h1>
        <p>
          {stripeTestPublishableKey
            ? 'This selection is unavailable. Please choose the item again.'
            : 'Stripe test checkout is currently unavailable.'}
        </p>
        <Link href="/products" className="underline underline-offset-4">
          Browse products
        </Link>
      </div>
    )
  }

  const catalog = item ? [item] : await fetchProducts().catch(() => null)
  if (!catalog) return <CatalogUnavailable />
  const cartProducts = catalog.map(
    ({ id, name, price, images, colors, sizes }) => ({
      id,
      name,
      price,
      images,
      colors,
      sizes,
    }),
  )
  const destination = item ? buyNowPath(item) : '/cart'
  return (
    <SessionBoundary requireFor={destination}>
      <CartCheckout key={destination} item={item} catalog={cartProducts} />
    </SessionBoundary>
  )
}
