import CatalogUnavailable from '@/components/CatalogUnavailable'
import ProductInteraction, {
  ProductImage,
} from '@/components/Product/ProductInteraction'
import { cache } from 'react'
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

const ProductPage = async ({ params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params
  const product = await loadProduct(id)
  if (product === undefined) return <CatalogUnavailable />

  return (
    <main className="flex flex-col gap-6 lg:flex-row lg:gap-12 mt-6 lg:mt-12">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: productJsonLd(product) }}
      />
      <ProductImage product={product} />
      {/* DETAILS */}
      <div className="w-full lg:w-6/12 flex flex-col gap-4">
        <h1 className="text-2xl font-medium">{product.name}</h1>
        <p className="text-gray-500">{product.description}</p>
        <h2 className="text-2xl font-semibold">${product.price}</h2>
        <ProductInteraction key={product.id} product={product} />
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
