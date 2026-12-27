import CatalogUnavailable from '@/components/CatalogUnavailable'
import ProductInteraction from '@/components/Product/ProductInteraction'
import { cache, Suspense } from 'react'
import type { Metadata } from 'next'
import Image from 'next/image'
import { notFound } from 'next/navigation'
import { fetchProduct } from '@/lib/product'
import { productJsonLd, productMetadata } from '@/lib/seo'

// Share the validated result between metadata and the page for this request only.
const loadProduct = cache(async (id: string) => {
  const product = await fetchProduct(id).catch(() => undefined)
  if (product === null) notFound()
  return product
})

export const generateMetadata = async ({
  params,
}: {
  params: Promise<{ id: string }>
}): Promise<Metadata> => {
  const { id } = await params
  const product = await loadProduct(id)
  if (product === undefined)
    return { title: 'Product unavailable', robots: { index: false } }

  return productMetadata(product)
}

const ProductPage = async ({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ size?: string | string[]; color?: string | string[] }>
}) => {
  const { id } = await params
  const query = await searchParams
  const size = Array.isArray(query.size) ? query.size[0] : query.size
  const color = Array.isArray(query.color) ? query.color[0] : query.color

  const product = await loadProduct(id)
  if (product === undefined) return <CatalogUnavailable />

  const selectedSize =
    size && product.sizes.includes(size) ? size : product.sizes[0]!
  const selectedColor =
    color && product.colors.includes(color) ? color : product.colors[0]!

  return (
    <main className="flex flex-col gap-4 lg:flex-row md:gap-12 mt-12">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: productJsonLd(product) }}
      />
      {/* IMAGE */}
      <div className="w-full lg:w-6/12 relative aspect-2/3">
        <Image
          src={product.images[selectedColor]!}
          alt={product.name}
          fill
          sizes="(min-width: 1280px) 552px, (min-width: 1024px) 360px, (min-width: 768px) 672px, (min-width: 640px) 576px, calc(100vw - 2rem)"
          loading="eager"
          fetchPriority="high"
          className="object-contain rounded-md"
        />
      </div>
      {/* DETAILS */}
      <div className="w-full lg:w-6/12 flex flex-col gap-4">
        <h1 className="text-2xl font-medium">{product.name}</h1>
        <p className="text-gray-500">{product.description}</p>
        <h2 className="text-2xl font-semibold">${product.price}</h2>
        {/* INTERACTION */}
        <Suspense fallback={null}>
          <ProductInteraction
            product={product}
            selectedSize={selectedSize}
            selectedColor={selectedColor}
          />
        </Suspense>
        {/* CARD INFO */}
        <div className="flex items-center gap-2 mt-4">
          <Image
            src="/klarna.png"
            alt="klarna"
            width={50}
            height={25}
            className="rounded-md"
          />
          <Image
            src="/cards.png"
            alt="cards"
            width={50}
            height={25}
            className="rounded-md"
          />
          <Image
            src="/stripe.png"
            alt="stripe"
            width={50}
            height={25}
            className="rounded-md"
          />
        </div>
        <div className="text-gray-500 text-xs">
          Choose <strong>Buy this item</strong> to check out just this
          selection. Your cart will stay unchanged. This demo uses Stripe test
          cards. No real charges or shipments.
        </div>
      </div>
    </main>
  )
}

export default ProductPage
