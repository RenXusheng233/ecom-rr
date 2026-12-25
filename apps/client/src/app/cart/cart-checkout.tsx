'use client'

import ShippingForm from '@/components/CartForm/ShippingForm'
import StripePaymentForm from '@/components/CartForm/StripePaymentForm'
import useCartStore from '@/stores/cartStore'
import { ShippingFormInputs } from '@/types'
import { CartItemType } from '@repo/types'
import { ArrowRight, Trash2 } from 'lucide-react'
import Image from 'next/image'
import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useState } from 'react'

const STEP = 'step'

const steps = [
  { id: 1, title: 'Shopping Cart' },
  { id: 2, title: 'Shipping Address' },
  { id: 3, title: 'Payment Method' },
]

const CartContent = () => {
  const searchParams = useSearchParams()
  const router = useRouter()
  const activeStep = parseInt(searchParams.get(STEP) || '1')

  const [shippingForm, setShippingForm] = useState<ShippingFormInputs>()

  const { cart: cartItems, removeFromCart } = useCartStore()

  return (
    <div className="flex flex-col items-center justify-center gap-8 mt-12">
      {/* TITLE */}
      <h1 className="text-2xl font-medium">Your Shopping Cart</h1>
      {/* STEPS */}
      <div className="flex flex-col lg:flex-row gap-8 lg:gap-16 items-center">
        {steps.map(({ id, title }) => (
          <div
            key={id}
            className={`flex items-center gap-2 border-b-2 pb-2
                        ${id === activeStep ? 'border-gray-800' : 'border-gray-400'}`}
          >
            <div
              className={`w-6 h-6 rounded-full text-white p-4 flex items-center justify-center
                          ${id === activeStep ? 'bg-gray-800 ' : 'bg-gray-400'}`}
            >
              {id}
            </div>
            <p
              className={`text-sm font-medium ${id === activeStep ? 'text-gray-800' : 'text-gray-400'}`}
            >
              {title}
            </p>
          </div>
        ))}
      </div>
      {/* STEPS & DETAILS */}
      <div className="w-full flex flex-col lg:flex-row gap-16">
        {/* STEPS */}
        <div className="w-full lg:w-7/12 shadow-lg border border-gray-100 rounded-lg flex flex-col gap-8 p-4 sm:p-8">
          {activeStep === 1 ? (
            cartItems.map(
              (
                {
                  id,
                  name,
                  price,
                  images,
                  quantity,
                  selectedSize,
                  selectedColor,
                },
                idx,
              ) => (
                <div
                  key={id + selectedSize + selectedColor}
                  className="flex items-center justify-between"
                >
                  {/* IMAGE AND DETAILS */}
                  <div className="flex gap-8">
                    {/* IMAGE */}
                    <div className="relative w-32 h-32 bg-gray-50 rounded-lg overflow-hidden">
                      <Image
                        src={
                          (images as Record<string, string>)?.[selectedColor] ||
                          ''
                        }
                        alt={name}
                        fill
                        sizes="auto"
                        loading="eager"
                        className="object-contain"
                      />
                    </div>
                    {/* ITEM DETAILS */}
                    <div className="flex flex-col justify-between">
                      <div className="flex flex-col gap-1">
                        <p className="text-sm font-medium">{name}</p>
                        <p className="text-xs text-gray-500">
                          Quantity:&nbsp;{quantity}
                        </p>
                        <p className="text-xs text-gray-500">
                          Size:&nbsp;{selectedSize}
                        </p>
                        <p className="text-xs text-gray-500">
                          Color:&nbsp;{selectedColor}
                        </p>
                      </div>
                      <p className="font-medium">
                        ${(price * quantity).toFixed(2)} estimated
                      </p>
                    </div>
                  </div>
                  {/* DELETE BUTTON */}
                  <button
                    onClick={() =>
                      removeFromCart(cartItems[idx] as CartItemType)
                    }
                    className="w-8 h-8 rounded-full bg-red-100 text-red-500 flex items-center justify-center
                             cursor-pointer hover:bg-red-200 transition-all duration-300"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ),
            )
          ) : activeStep === 2 ? (
            <ShippingForm setShippingForm={setShippingForm} />
          ) : activeStep === 3 && shippingForm ? (
            <>
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-gray-800">
                <h2 className="font-semibold">Stripe test mode</h2>
                <p className="mt-1">
                  Use this test card only. Never enter real card details.
                </p>
                <p className="my-2 select-all font-mono text-lg font-semibold tracking-wide">
                  4242 4242 4242 4242
                </p>
                <p>Use any future expiry date and any three-digit CVC.</p>
              </div>
              <StripePaymentForm shippingForm={shippingForm} />
            </>
          ) : (
            <p className="text-sm text-gray-500">
              Please fill in the shipping form to continue.
            </p>
          )}
        </div>
        {/* DETAILS */}
        <div className="w-full lg:w-5/12 shadow-lg border border-gray-100 rounded-lg flex flex-col gap-8 p-8 h-max">
          <h2 className="font-semibold">Cart Details</h2>
          <div className="flex flex-col gap-4">
            <div className="flex justify-between text-sm">
              <p className="text-gray-500">Estimated subtotal</p>
              <p className="font-medium">
                $
                {cartItems
                  .reduce((curr, prev) => curr + prev.price * prev.quantity, 0)
                  .toFixed(2)}
              </p>
            </div>
            <p className="text-xs text-gray-500">
              Stripe shows the final test amount. You won’t be charged.
            </p>
          </div>
          {activeStep === 1 && (
            <button
              onClick={() => router.push('/cart?step=2', { scroll: false })}
              className="w-full bg-gray-800 text-white p-2 rounded-lg cursor-pointer flex gap-2
                         items-center justify-center hover:bg-gray-900 transition-all duration-300"
            >
              Continue
              <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

const CartCheckout = () => (
  <Suspense fallback={null}>
    <CartContent />
  </Suspense>
)

export default CartCheckout
