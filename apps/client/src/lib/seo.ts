import type { ProductType } from '@repo/types'
import type { Metadata } from 'next'
import { readFilters, type CatalogParams } from './catalog-query'

// Use the public demo domain even when rendering on a deployment alias.
export const storefrontOrigin = 'https://ecom-rr-storefront.vercel.app'

function pageMetadata(
  path: string,
  title: string,
  description: string,
  image: string,
  index = true,
): Metadata {
  const url = storefrontOrigin + path
  const images = [new URL(image, storefrontOrigin).href]
  return {
    title,
    description,
    robots: { index, follow: true },
    alternates: index ? { canonical: url } : undefined,
    openGraph: {
      type: 'website',
      siteName: 'TrendRR',
      url,
      title,
      description,
      images,
    },
    twitter: { card: 'summary_large_image', title, description, images },
  }
}

export function listingMetadata(
  path: '/' | '/products',
  params: CatalogParams,
) {
  const { category, search } = readFilters(params)
  const home = path === '/'
  return pageMetadata(
    path,
    home
      ? 'TrendRR | Everyday clothing and accessories'
      : 'Browse the collection | TrendRR',
    home
      ? 'Explore everyday clothing, shoes and accessories in the TrendRR demo store. Try checkout without real charges or shipments.'
      : 'Browse the TrendRR demo collection by category, size and color. Try a simulated checkout with no real charges or shipments.',
    '/off-duty.webp',
    !category && !(search && !home),
  )
}

export function productMetadata(product: ProductType) {
  return pageMetadata(
    `/products/${product.id}`,
    `${product.name} | TrendRR`,
    `${product.shortDescription || product.description} Demo only. No real charges or shipments.`,
    product.images[product.colors[0]!]!,
  )
}

export function productJsonLd(product: ProductType) {
  // The catalog demonstrates checkout. Nothing is offered for sale.
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    url: `${storefrontOrigin}/products/${product.id}`,
    name: product.name,
    description: product.description,
    image: product.colors.map(
      (color) => new URL(product.images[color]!, storefrontOrigin).href,
    ),
    color: product.colors,
    size: product.sizes,
  }
  return JSON.stringify(data).replace(/</g, '\\u003c')
}
