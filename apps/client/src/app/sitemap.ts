import type { MetadataRoute } from 'next'
import { fetchProducts } from '../lib/product'
import { storefrontOrigin } from '../lib/seo'

export const dynamic = 'force-dynamic'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const products = await fetchProducts()
  return [
    { url: `${storefrontOrigin}/` },
    { url: `${storefrontOrigin}/products` },
    ...products.map(({ id, updatedAt }) => ({
      url: `${storefrontOrigin}/products/${id}`,
      lastModified: updatedAt,
    })),
  ]
}
