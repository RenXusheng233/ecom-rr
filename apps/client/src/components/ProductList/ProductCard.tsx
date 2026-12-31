'use client'

import ColorPicker from '@/components/Product/ColorPicker'
import { productPath, resolveVariant } from '@/lib/catalog-query'
import { useAddToCart } from '@/components/CartFeedback'
import { ProductType } from '@repo/types'
import { ShoppingCart } from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'
import { useState } from 'react'
import CatalogSelect from './CatalogSelect'

const ProductCard = ({ product }: { product: ProductType }) => {
  const { name, shortDescription, sizes, colors, images, price } = product

  const [size, setSize] = useState(sizes[0]!)
  const [color, setColor] = useState(colors[0]!)
  const { selectedSize, selectedColor } = resolveVariant(product, size, color)
  const href = productPath(product, selectedSize, selectedColor)
  const addToCart = useAddToCart()

  const handleAddToCart = () => {
    addToCart({
      ...product,
      quantity: 1,
      selectedSize,
      selectedColor,
    })
  }

  return (
    <div className="flex flex-col overflow-hidden rounded-lg shadow-lg">
      {/* IMAGE */}
      <Link href={href} prefetch={false}>
        <div className="relative aspect-2/3">
          <Image
            src={images[selectedColor]!}
            alt={`${name} in ${selectedColor}`}
            className="object-cover motion-safe:transition-transform motion-safe:duration-300 motion-safe:hover:scale-105"
            fill
            sizes="auto"
          />
        </div>
      </Link>
      {/* PRODUCT DETAIL */}
      <div className="flex flex-1 flex-col gap-4 p-4 lg:gap-3">
        <h2 className="font-medium truncate">
          <Link href={href} prefetch={false}>
            {name}
          </Link>
        </h2>
        <p className="text-sm text-gray-500">{shortDescription}</p>
        <div className="mt-auto flex flex-wrap gap-x-3 gap-y-2">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Size
            <CatalogSelect
              name="size"
              className="w-20 lg:h-8 lg:w-19 lg:pr-8"
              aria-label={`Size for ${name}`}
              value={selectedSize}
              onChange={(e) => setSize(e.target.value)}
            >
              {sizes.map((size) => (
                <option key={size} value={size}>
                  {size.toUpperCase()}
                </option>
              ))}
            </CatalogSelect>
          </label>
          <ColorPicker
            compact
            productName={name}
            colors={colors}
            selectedColor={selectedColor}
            onChange={setColor}
          />
        </div>
        {/* PRICE AND ADD TO CART */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-medium lg:font-semibold">${price.toFixed(2)}</p>
          <button
            onClick={handleAddToCart}
            className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-gray-300 px-3 text-sm transition-colors hover:bg-black hover:text-white lg:min-h-9 lg:px-2.5"
          >
            <ShoppingCart className="w-4 h-4" />
            Add to Cart
          </button>
        </div>
      </div>
    </div>
  )
}

export default ProductCard
