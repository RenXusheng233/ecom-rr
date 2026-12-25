import ProductInteraction from '@/components/Product/ProductInteraction'
import { Suspense } from 'react'
import Image from 'next/image'
import { notFound } from 'next/navigation'
import { fetchProduct } from '@/lib/product'

export const generateMetadata = async ({
  params,
}: {
  params: Promise<{ id: string }>
}) => {
  const { id } = await params
  const product = await fetchProduct(id)
  if (!product) notFound()

  return {
    title: product.name,
    description: product.description,
  }
}

const ProductPage = async ({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ size: string; color: string }>
}) => {
  const { id } = await params
  const { size, color } = await searchParams

  const product = await fetchProduct(id)
  if (!product) notFound()

  const selectedSize = product.sizes.includes(size) ? size : product.sizes[0]!
  const selectedColor = product.colors.includes(color)
    ? color
    : product.colors[0]!

  return (
    <div className="flex flex-col gap-4 lg:flex-row md:gap-12 mt-12">
      {/* IMAGE */}
      <div className="w-full lg:w-6/12 relative aspect-2/3">
        <Image
          src={
            (product.images as Record<string, string>)?.[selectedColor] || ''
          }
          alt={product.name}
          fill
          sizes="auto"
          loading="eager"
          className="object-contain rounded-md"
        />
      </div>
      {/* DETAILS */}
      <div className="w-full lg:6/12 flex flex-col gap-4">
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
    </div>
  )
}

export default ProductPage
