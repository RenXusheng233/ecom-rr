'use client'

import dynamic from 'next/dynamic'
import { buyNowPath } from '@/lib/buy-now'
import { reviewCart, type CartProduct } from '@/lib/cart'
import useCartStore from '@/stores/cartStore'
import { ShippingFormInputs } from '@/types'
import { CartItemType } from '@repo/types'
import { ArrowRight, ShoppingCart, Trash2 } from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useMemo, useState } from 'react'

const ShippingForm = dynamic(
  () => import('@/components/CartForm/ShippingForm'),
  {
    loading: () => <p role="status">Loading shipping form…</p>,
  },
)
const PaymentForm = dynamic(() => import('@/components/CartForm/PaymentForm'), {
  loading: () => <p role="status">Loading payment form…</p>,
})

type Props = { item: CartItemType | null; catalog: CartProduct[] }

const steps = [
  { id: 1, title: 'Shopping Cart' },
  { id: 2, title: 'Shipping Address' },
  { id: 3, title: 'Payment Method' },
]

const CartContent = ({ item, catalog }: Props) => {
  const searchParams = useSearchParams()
  const router = useRouter()
  const [shippingForm, setShippingForm] = useState<ShippingFormInputs>()
  const { cart, removeFromCart, acceptCartPrices, hasHydrated } = useCartStore()
  const {
    lines,
    items: cartItems,
    subtotal,
  } = useMemo(
    () => reviewCart(item ? [item] : cart, catalog),
    [item, cart, catalog],
  )
  const pricesChanged = lines.some((line) => line.previousPrice !== undefined)
  const step = searchParams.get('step')
  let activeStep = 1
  if (subtotal && !pricesChanged && (item || step === '2' || step === '3')) {
    activeStep = step === '3' && shippingForm ? 3 : 2
  }

  if (!item && !hasHydrated) return <p role="status">Loading cart…</p>
  if (!cartItems.length || (item && !subtotal)) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-center">
        <ShoppingCart
          aria-hidden="true"
          className="mb-2 h-10 w-10 text-gray-400"
        />
        <h1 className="text-2xl font-medium">
          {item ? 'Checkout unavailable' : 'Your cart is empty'}
        </h1>
        <p className="text-sm text-gray-600">
          {item
            ? 'Please choose another item.'
            : 'Looks like you haven’t added anything yet.'}
        </p>
        <Link
          href="/products"
          className="mt-3 rounded-lg bg-gray-800 px-5 py-2.5 text-sm font-medium text-white hover:bg-gray-900"
        >
          Browse products
        </Link>
      </div>
    )
  }

  return (
    <div className="flex flex-col items-center justify-center gap-8 mt-12">
      {/* TITLE */}
      <h1 className="text-2xl font-medium">
        {item ? 'Checkout' : 'Your Shopping Cart'}
      </h1>
      {/* STEPS */}
      <div className="flex flex-col lg:flex-row gap-8 lg:gap-16 items-center">
        {steps.slice(item ? 1 : 0).map(({ id, title }, index) => (
          <div
            key={id}
            className={`flex items-center gap-2 border-b-2 pb-2
                        ${id === activeStep ? 'border-gray-800' : 'border-gray-400'}`}
          >
            <div
              className={`w-6 h-6 rounded-full text-white p-4 flex items-center justify-center
                          ${id === activeStep ? 'bg-gray-800 ' : 'bg-gray-400'}`}
            >
              {index + 1}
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
      <div
        className={`w-full flex ${item ? 'flex-col-reverse' : 'flex-col'} lg:flex-row gap-8 lg:gap-16`}
      >
        {/* STEPS */}
        <div className="w-full lg:w-7/12 shadow-lg border border-gray-100 rounded-lg flex flex-col gap-8 p-4 sm:p-8">
          {activeStep === 1 ? (
            lines.map(({ item: line, issue, previousPrice }) => {
              const {
                id,
                name,
                price,
                images,
                quantity,
                selectedSize,
                selectedColor,
              } = line
              return (
                <div
                  key={JSON.stringify([id, selectedSize, selectedColor])}
                  className="flex items-center justify-between"
                >
                  {/* IMAGE AND DETAILS */}
                  <div className="flex gap-3 sm:gap-8">
                    {/* IMAGE */}
                    <div className="relative size-20 shrink-0 sm:size-32 bg-gray-50 rounded-lg overflow-hidden">
                      {!issue && (
                        <Image
                          src={images[selectedColor]!}
                          alt={name}
                          fill
                          sizes="(min-width: 640px) 128px, 80px"
                          loading="eager"
                          className="object-contain"
                        />
                      )}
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
                      {issue ? (
                        <p className="text-sm text-red-700">{issue}</p>
                      ) : (
                        <>
                          {previousPrice !== undefined && (
                            <p role="status" className="text-xs text-amber-800">
                              {previousPrice === null
                                ? 'Please review the current price of'
                                : `Price changed from $${previousPrice.toFixed(2)} to`}{' '}
                              ${price.toFixed(2)} each.
                            </p>
                          )}
                          <p className="font-medium">
                            ${(price * quantity).toFixed(2)} estimated
                          </p>
                        </>
                      )}
                    </div>
                  </div>
                  {/* DELETE BUTTON */}
                  <button
                    aria-label={`Remove ${name} from cart`}
                    onClick={() => removeFromCart(line)}
                    className="w-8 h-8 shrink-0 rounded-full bg-red-100 text-red-500 flex items-center justify-center
                             cursor-pointer hover:bg-red-200 transition-all duration-300"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              )
            })
          ) : activeStep === 2 ? (
            <ShippingForm
              onContinue={(shipping) => {
                setShippingForm(shipping)
                router.push(
                  item ? buyNowPath(item) + '&step=3' : '/cart?step=3',
                  { scroll: false },
                )
              }}
            />
          ) : (
            shippingForm && (
              <PaymentForm
                shippingForm={shippingForm}
                items={cartItems}
                source={item ? 'buy-now' : 'cart'}
              />
            )
          )}
        </div>
        {/* DETAILS */}
        <div className="w-full lg:w-5/12 shadow-lg border border-gray-100 rounded-lg flex flex-col gap-8 p-8 h-max">
          <h2 className="font-semibold">
            {item ? 'Order details' : 'Cart Details'}
          </h2>
          {item && (
            <div className="space-y-1 text-sm">
              <p className="font-medium">{item.name}</p>
              <p>
                Size {item.selectedSize} · {item.selectedColor} · Qty{' '}
                {item.quantity}
              </p>
              <p className="text-xs text-gray-500">
                Only this selection is included. Your cart will stay unchanged.
              </p>
            </div>
          )}
          {!subtotal ? (
            <p role="alert" className="text-sm text-red-700">
              Remove unavailable items before checking out.
            </p>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="flex justify-between text-sm">
                <p className="text-gray-500">Estimated subtotal</p>
                <p className="font-medium">${subtotal.toFixed(2)}</p>
              </div>
              <p className="text-xs text-gray-500">
                Stripe shows the final test amount. You won’t be charged.
              </p>
            </div>
          )}
          {activeStep === 1 && subtotal > 0 && (
            <button
              onClick={() => {
                if (pricesChanged) acceptCartPrices(cartItems)
                router.push('/cart?step=2', { scroll: false })
              }}
              className="w-full bg-gray-800 text-white p-2 rounded-lg cursor-pointer flex gap-2
                         items-center justify-center hover:bg-gray-900 transition-all duration-300"
            >
              {pricesChanged
                ? 'Accept updated prices and continue'
                : cartItems.length === 1 && cartItems[0]?.quantity === 1
                  ? 'Continue to checkout'
                  : 'Buy these items'}
              <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

const CartCheckout = (props: Props) => (
  <Suspense fallback={null}>
    <CartContent {...props} />
  </Suspense>
)

export default CartCheckout
