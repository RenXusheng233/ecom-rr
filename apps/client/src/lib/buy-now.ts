import type { CartItemType, ProductType } from '@repo/types'

export type CartParams = Record<string, string | string[] | undefined>

export function buyNowPath(
  item: Pick<
    CartItemType,
    'id' | 'quantity' | 'selectedSize' | 'selectedColor'
  >,
) {
  const params = new URLSearchParams({
    buy: String(item.id),
    size: item.selectedSize,
    color: item.selectedColor,
    quantity: String(item.quantity),
  })
  return `/cart?${params}`
}

export async function directPurchase(
  params: CartParams,
  load: (id: string) => Promise<ProductType | null>,
): Promise<CartItemType | null> {
  const { buy, size, color, quantity } = params
  if (
    typeof buy !== 'string' ||
    !/^[1-9]\d*$/.test(buy) ||
    Number(buy) > 2_147_483_647 ||
    typeof quantity !== 'string' ||
    !/^[1-9]\d*$/.test(quantity) ||
    !Number.isSafeInteger(Number(quantity)) ||
    typeof size !== 'string' ||
    typeof color !== 'string'
  )
    return null

  const product = await load(buy)
  if (
    !product ||
    product.id !== Number(buy) ||
    !product.sizes.includes(size) ||
    !product.colors.includes(color)
  )
    return null
  return {
    ...product,
    selectedSize: size,
    selectedColor: color,
    quantity: Number(quantity),
  }
}
