import type { CartItemType, ProductType } from '@repo/types'

export type CartProduct = Pick<
  ProductType,
  'id' | 'name' | 'price' | 'colors' | 'sizes' | 'images'
>

export function sameVariant(a: CartItemType, b: CartItemType) {
  return (
    a.id === b.id &&
    a.selectedSize === b.selectedSize &&
    a.selectedColor === b.selectedColor
  )
}

export function addCartItem(cart: CartItemType[], item: CartItemType) {
  const index = cart.findIndex((line) => sameVariant(line, item))
  if (index < 0) return [...cart, item]
  return cart.map((line, i) =>
    i === index ? { ...item, quantity: line.quantity + item.quantity } : line,
  )
}

export function checkoutSubtotal(items: { price: number; quantity: number }[]) {
  let subtotal = 0
  for (const { price, quantity } of items) {
    if (
      !Number.isFinite(price) ||
      price <= 0 ||
      !Number.isSafeInteger(quantity) ||
      quantity <= 0
    )
      return 0
    subtotal += price * quantity
  }
  return Number.isFinite(subtotal) ? subtotal : 0
}

type CartLine = {
  item: CartItemType
  issue?: string
  previousPrice?: number | null
}

export function reviewCart(cart: CartItemType[], catalog: CartProduct[]) {
  const byId = new Map(catalog.map((product) => [product.id, product]))
  const lines = cart.map((item): CartLine => {
    const product = byId.get(item.id)
    if (!product || product.price <= 0)
      return { item, issue: 'This product is no longer available.' }
    if (
      !product.sizes.includes(item.selectedSize) ||
      !product.colors.includes(item.selectedColor)
    )
      return { item, issue: 'This size or color is no longer available.' }
    if (!Number.isSafeInteger(item.quantity) || item.quantity <= 0)
      return {
        item,
        issue: 'Invalid quantity. Remove this item and add it again.',
      }
    return {
      item: { ...item, ...product },
      previousPrice:
        item.price === product.price
          ? undefined
          : Number.isFinite(item.price)
            ? item.price
            : null,
    }
  })
  const items = lines.map((line) => line.item)
  const subtotal = lines.some((line) => line.issue)
    ? 0
    : checkoutSubtotal(items)
  return { lines, items, subtotal }
}
