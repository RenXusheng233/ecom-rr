'use client'

import { productPath } from '@/lib/catalog-query'
import { buyNowPath } from '@/lib/buy-now'
import useCartStore from '@/stores/cartStore'
import { ProductType } from '@repo/types'
import { Minus, Plus, ShoppingCart } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'react-toastify'

const ProductInteraction = ({
  product,
  selectedSize,
  selectedColor,
}: {
  product: ProductType
  selectedSize: string
  selectedColor: string
}) => {
  const router = useRouter()

  const [quantity, setQuantity] = useState<number>(1)

  const addToCart = useCartStore((state) => state.addToCart)

  const selectVariant = (size: string, color: string) => {
    router.push(productPath(product, size, color), { scroll: false })
  }

  const handleAddToCart = () => {
    addToCart({
      ...product,
      quantity,
      selectedSize,
      selectedColor,
    })

    toast.success('Product added to cart.')
  }

  const handleBuyThisItem = () => {
    router.push(
      buyNowPath({ id: product.id, quantity, selectedSize, selectedColor }),
    )
  }

  return (
    <div className="flex flex-col gap-4 mt-4">
      {/* SIZE */}
      <div className="flex flex-col text-xs gap-2">
        <span className="text-gray-500">Size</span>
        <div className="flex flex-wrap items-center gap-2">
          {product.sizes.map((size) => (
            <button
              key={size}
              type="button"
              aria-pressed={selectedSize === size}
              onClick={() => selectVariant(size, selectedColor)}
              className={`cursor-pointer border p-0.5
                          ${selectedSize === size ? 'border-b-gray-600' : 'border-gray-300'}`}
            >
              <span
                className={`min-w-7 px-1 h-7 flex items-center justify-center
                            ${selectedSize === size ? 'bg-black text-white' : 'bg-white text-black'}`}
              >
                {size.toUpperCase()}
              </span>
            </button>
          ))}
        </div>
      </div>
      {/* COLOR */}
      <div className="flex flex-col text-xs gap-2">
        <span className="text-gray-500">Color</span>
        <div className="flex flex-wrap items-center gap-2">
          {product.colors.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={color}
              aria-pressed={selectedColor === color}
              onClick={() => selectVariant(selectedSize, color)}
              className={`cursor-pointer border p-0.5
                          ${selectedColor === color ? 'border-gray-300' : 'border-white'}`}
            >
              <span
                className="block w-6 h-6"
                style={{ backgroundColor: color }}
              />
            </button>
          ))}
        </div>
      </div>
      {/* QUANTITY */}
      <div className="flex flex-col text-xs gap-2">
        <span className="text-gray-500">Quantity</span>
        <div className="flex items-center gap-2">
          <button
            className="cursor-pointer border border-gray-300 p-1"
            aria-label="Decrease quantity"
            disabled={quantity === 1}
            onClick={() => setQuantity((quantity) => quantity - 1)}
          >
            <Minus className="w-4 h-4" />
          </button>
          <span className="font-medium text-base">{quantity}</span>
          <button
            className="cursor-pointer border border-gray-300 p-1"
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
        className="bg-gray-800 text-white rounded-md cursor-pointer shadow-lg
               flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium"
      >
        <Plus className="w-4 h-4" />
        Add to Cart
      </button>
      <button
        onClick={handleBuyThisItem}
        className="ring-1 ring-gray-400 text-gray-800 rounded-md cursor-pointer shadow-lg
               flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium"
      >
        <ShoppingCart className="w-4 h-4" />
        Buy this item
      </button>
    </div>
  )
}

export default ProductInteraction
