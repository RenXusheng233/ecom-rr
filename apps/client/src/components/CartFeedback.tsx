'use client'

import useCartStore from '@/stores/cartStore'
import type { CartStoreActionsType } from '@/types'
import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from 'react'

type AddToCart = CartStoreActionsType['addToCart']
const AddToCartContext = createContext<AddToCart | null>(null)

export function useAddToCart() {
  const add = useContext(AddToCartContext)
  if (!add) throw new Error('useAddToCart requires CartFeedback')
  return add
}

export default function CartFeedback({ children }: { children: ReactNode }) {
  const add = useCartStore((state) => state.addToCart)
  const [notifications, setNotifications] =
    useState<typeof import('react-toastify')>()
  const addToCart = useCallback<AddToCart>(
    (item) => {
      add(item)
      // The cart badge announces the new count even if this optional chunk fails.
      void import('react-toastify').then(
        (module) => {
          setNotifications(module)
          module.toast.success('Product added to cart.')
        },
        () => undefined,
      )
    },
    [add],
  )

  return (
    <AddToCartContext.Provider value={addToCart}>
      {children}
      {notifications && (
        <notifications.ToastContainer position="bottom-right" />
      )}
    </AddToCartContext.Provider>
  )
}
