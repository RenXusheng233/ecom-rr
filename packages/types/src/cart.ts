import type { ProductType } from './product'

export type CartItemType = ProductType & {
  quantity: number
  selectedSize: string
  selectedColor: string
}
