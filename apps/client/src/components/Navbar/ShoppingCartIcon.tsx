'use client'

import useCartStore from '@/stores/cartStore'
import { ShoppingCart } from 'lucide-react'
import Link from 'next/link'

const ShoppingCartIcon = () => {
  const count = useCartStore(({ cart, hasHydrated }) =>
    hasHydrated ? cart.reduce((total, item) => total + item.quantity, 0) : null,
  )

  return (
    <Link
      href="/cart"
      className="relative"
      aria-live="polite"
      aria-atomic="true"
    >
      <span className="sr-only">Shopping cart</span>
      <ShoppingCart className="w-4 h-4 text-gray-600" />
      {count !== null && (
        <span className="absolute -top-3 -right-3 bg-amber-400 text-gray-600 rounded-full w-4 h-4 flex items-center justify-center text-sm font-medium">
          {count}
        </span>
      )}
    </Link>
  )
}

export default ShoppingCartIcon
