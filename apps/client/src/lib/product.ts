import type { ProductType } from '@repo/types'
import { catalogOrigin } from './catalog-api'

export const fetchProduct = async (id: string) => {
  const res = await fetch(`${catalogOrigin}/products/${id}`)
  if (res.status === 400 || res.status === 404) return null
  if (!res.ok) throw new Error('Failed to load product')
  const product: ProductType = await res.json()
  return product
}
