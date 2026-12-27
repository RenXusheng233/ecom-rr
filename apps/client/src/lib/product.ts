import type { ProductType } from '@repo/types'
import { z } from 'zod'
import { catalogOrigin } from './catalog-api'
import { catalogQuery, type Filters } from './catalog-query'

const productSchema = z
  .object({
    id: z.number().int().positive(),
    name: z.string().min(1),
    shortDescription: z.string(),
    description: z.string(),
    price: z.number(),
    sizes: z.array(z.string().min(1)).min(1),
    colors: z.array(z.string().min(1)).min(1),
    images: z.record(z.string(), z.string().min(1)),
    categorySlug: z.string(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .refine(({ colors, images }) =>
    colors.every((color) => Object.hasOwn(images, color)),
  )

export async function fetchProducts(
  filters: Filters = {},
  limit?: number,
): Promise<ProductType[]> {
  const params = catalogQuery(filters)
  if (limit !== undefined) params.set('limit', String(limit))
  const res = await fetch(
    `${catalogOrigin}/products${params.size ? '?' + params : ''}`,
    { cache: 'no-store' },
  )
  if (!res.ok) throw new Error('Failed to load products')
  return productSchema.array().parse(await res.json())
}

export const fetchProduct = async (id: string): Promise<ProductType | null> => {
  if (!/^[1-9]\d*$/.test(id) || Number(id) > 2_147_483_647) return null
  const res = await fetch(`${catalogOrigin}/products/${id}`, {
    cache: 'no-store',
  })
  if (res.status === 400 || res.status === 404) return null
  if (!res.ok) throw new Error('Failed to load product')
  const product = productSchema.parse(await res.json())
  if (product.id !== Number(id)) throw new Error('Unexpected product')
  return product
}
