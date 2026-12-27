'use client'

import { productPath } from '@/lib/catalog-query'
import useCartStore from '@/stores/cartStore'
import { ProductType } from '@repo/types'
import { ShoppingCart } from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'
import { useState } from 'react'
import { toast } from 'react-toastify'

const ProductCard = ({ product }: { product: ProductType }) => {
  const { name, shortDescription, sizes, colors, images, price } = product

  const [size, setSize] = useState(sizes[0]!)
  const [color, setColor] = useState(colors[0]!)
  const selectedSize = sizes.includes(size) ? size : sizes[0]!
  const selectedColor = colors.includes(color) ? color : colors[0]!
  const href = productPath(product, selectedSize, selectedColor)
  const addToCart = useCartStore((state) => state.addToCart)

  const handleAddToCart = () => {
    addToCart({
      ...product,
      quantity: 1,
      selectedSize,
      selectedColor,
    })
    toast.success('Product added to cart.')
  }

  return (
    <div className="shadow-lg rounded-lg overflow-hidden">
      {/* IMAGE */}
      <Link href={href}>
        <div className="relative aspect-2/3">
          <Image
            src={images[selectedColor]!}
            alt={name}
            className="object-cover hover:scale-105 transition-all duration-300"
            fill
            sizes="auto"
          />
        </div>
      </Link>
      {/* PRODUCT DETAIL */}
      <div className="flex flex-col gap-4 p-4">
        <h2 className="font-medium truncate">
          <Link href={href}>{name}</Link>
        </h2>
        <p className="text-sm text-gray-500">{shortDescription}</p>
        {/* PRODUCT TYPES */}
        <div className="flex flex-wrap items-center gap-4 text-xs">
          {/* SIZES */}
          <div className="flex flex-col gap-1">
            <span className="text-gray-500">Size</span>
            <select
              name="size"
              aria-label={`Size for ${name}`}
              value={selectedSize}
              className="ring ring-gray-300 rounded-sm px-2 py-1"
              onChange={(e) => setSize(e.target.value)}
            >
              {sizes.map((size) => (
                <option key={size} value={size}>
                  {size.toUpperCase()}
                </option>
              ))}
            </select>
          </div>
          {/* COLORS */}
          <div className="flex flex-col gap-1">
            <span className="text-gray-500">Color</span>
            <div className="flex flex-wrap items-center gap-2">
              {colors.map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-label={`${color} for ${name}`}
                  aria-pressed={selectedColor === color}
                  onClick={() => setColor(color)}
                  className={`cursor-pointer border ${selectedColor === color ? 'border-gray-700' : 'border-gray-200'} rounded-full p-1`}
                >
                  <span
                    className="block size-4 rounded-full"
                    style={{ backgroundColor: color }}
                  />
                </button>
              ))}
            </div>
          </div>
        </div>
        {/* PRICE AND ADD TO CART */}
        <div className="flex items-center justify-between">
          <p className="font-medium">${price.toFixed(2)}</p>
          <button
            onClick={handleAddToCart}
            className="ring-1 ring-gray-200 shadow-lg rounded-md px-2 py-1 text-sm cursor-pointer
           hover:text-white hover:bg-black transition-all duration-300 flex items-center gap-2"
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
