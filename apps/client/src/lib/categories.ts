import { z } from 'zod'

const categories = z.array(
  z.object({
    id: z.number().int().positive(),
    name: z.string().min(1),
    slug: z.string().min(1),
  }),
)

export const fetchCategories = async (productServiceUrl: string) => {
  const response = await fetch(`${productServiceUrl}/categories`, {
    cache: 'no-store',
  })
  if (!response.ok) throw new Error('Failed to fetch categories')

  return categories.parse(await response.json())
}
