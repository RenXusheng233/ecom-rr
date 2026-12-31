'use client'

import { productPath, resolveVariant } from '@/lib/catalog-query'
import { buyNowPath } from '@/lib/buy-now'
import { useAddToCart } from '@/components/CartFeedback'
import type { ProductType } from '@repo/types'
import { Minus, Plus, ShoppingCart } from 'lucide-react'
import Image from 'next/image'
import { useRouter, useSearchParams } from 'next/navigation'
import { useId, useState } from 'react'
import ColorPicker from './ColorPicker'

type Props = { product: ProductType }

function readVariant(product: ProductType, query: URLSearchParams) {
  return resolveVariant(product, query.get('size'), query.get('color'))
}

export function ProductImage({ product }: Props) {
  const { selectedColor } = readVariant(product, useSearchParams())
  return (
    <div className="relative aspect-2/3 max-h-[55svh] w-full lg:w-6/12 lg:max-h-none">
      <Image
        src={product.images[selectedColor]!}
        alt={`${product.name} in ${selectedColor}`}
        fill
        sizes="(min-width: 1280px) 552px, (min-width: 1024px) 360px, (min-width: 768px) 672px, (min-width: 640px) 576px, calc(100vw - 2rem)"
        loading="eager"
        fetchPriority="high"
        className="rounded-md object-contain"
      />
    </div>
  )
}

const ProductInteraction = ({ product }: Props) => {
  const router = useRouter()
  const sizeGroup = useId()
  const { selectedSize, selectedColor } = readVariant(
    product,
    useSearchParams(),
  )
  const [quantity, setQuantity] = useState(1)
  const addToCart = useAddToCart()

  // A second input can arrive after pushState but before React renders the new URL.
  const currentVariant = () =>
    readVariant(product, new URLSearchParams(window.location.search))

  const selectVariant = (
    change: { selectedSize: string } | { selectedColor: string },
  ) => {
    const variant = { ...currentVariant(), ...change }
    const path = productPath(
      product,
      variant.selectedSize,
      variant.selectedColor,
    )
    window.history.pushState(null, '', path)
  }

  const handleAddToCart = () => {
    addToCart({
      ...product,
      quantity,
      ...currentVariant(),
    })
  }

  const handleBuyThisItem = () => {
    router.push(buyNowPath({ id: product.id, quantity, ...currentVariant() }))
  }

  return (
    <div className="mt-4 flex flex-col gap-4 lg:mt-1 lg:gap-3">
      <fieldset className="min-w-0">
        <legend className="mb-2 text-sm font-medium lg:mb-1 lg:text-base">
          Size
        </legend>
        <div className="flex flex-wrap gap-2">
          {product.sizes.map((size) => (
            <label key={size} className="cursor-pointer">
              <input
                className="peer sr-only"
                type="radio"
                name={sizeGroup}
                value={size}
                checked={selectedSize === size}
                onChange={() => selectVariant({ selectedSize: size })}
              />
              <span className="grid h-11 min-w-11 place-items-center rounded-md border border-gray-300 px-3 text-sm font-medium hover:border-gray-900 peer-checked:border-gray-900 peer-checked:bg-gray-900 peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-blue-700 lg:h-9 lg:min-w-9 lg:px-2 lg:text-base">
                {size.toUpperCase()}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <ColorPicker
        productName={product.name}
        colors={product.colors}
        selectedColor={selectedColor}
        onChange={(color) => selectVariant({ selectedColor: color })}
      />
      <div className="flex flex-col gap-2 text-sm font-medium lg:gap-1 lg:text-base">
        <span>Quantity</span>
        <div className="flex w-fit items-center rounded-md border border-gray-300">
          <button
            className="grid size-11 cursor-pointer place-items-center disabled:cursor-not-allowed disabled:text-gray-400 lg:size-9"
            aria-label="Decrease quantity"
            disabled={quantity === 1}
            onClick={() => setQuantity((quantity) => quantity - 1)}
          >
            <Minus className="w-4 h-4" />
          </button>
          <span className="min-w-8 text-center tabular-nums" aria-live="polite">
            {quantity}
          </span>
          <button
            className="grid size-11 cursor-pointer place-items-center disabled:cursor-not-allowed disabled:text-gray-400 lg:size-9"
            aria-label="Increase quantity"
            onClick={() => setQuantity((quantity) => quantity + 1)}
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
      </div>
      {/* BUTTONS */}
      <button
        onClick={handleAddToCart}
        className="bg-gray-800 text-white rounded-md cursor-pointer min-h-11
               flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium"
      >
        <Plus className="w-4 h-4" />
        Add to Cart
      </button>
      <button
        onClick={handleBuyThisItem}
        className="ring-1 ring-gray-400 text-gray-800 rounded-md cursor-pointer min-h-11
               flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium"
      >
        <ShoppingCart className="w-4 h-4" />
        Buy this item
      </button>
    </div>
  )
}

export default ProductInteraction
