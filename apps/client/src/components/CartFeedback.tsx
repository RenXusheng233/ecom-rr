'use client'

import useCartStore from '@/stores/cartStore'
import type { CartStoreActionsType } from '@/types'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'

type AddToCart = CartStoreActionsType['addToCart']
type Notifications = typeof import('react-toastify')
const AddToCartContext = createContext<AddToCart | null>(null)

function showSuccess({ toast }: Notifications) {
  toast.success('Product added to cart.')
}

export function useAddToCart() {
  const add = useContext(AddToCartContext)
  if (!add) throw new Error('useAddToCart requires CartFeedback')
  return add
}

export default function CartFeedback({ children }: { children: ReactNode }) {
  const add = useCartStore((state) => state.addToCart)
  const [notifications, setNotifications] = useState<Notifications>()
  const pending = useRef(0)

  useEffect(() => {
    if (!notifications) return
    // Strict Mode re-subscribes ToastContainer during mount, discarding its first queue.
    queueMicrotask(() => {
      while (pending.current > 0) {
        pending.current--
        showSuccess(notifications)
      }
    })
  }, [notifications])

  const addToCart = useCallback<AddToCart>(
    (item) => {
      add(item)
      if (notifications) {
        showSuccess(notifications)
        return
      }
      pending.current++
      // The cart badge announces the new count even if this optional chunk fails.
      if (pending.current === 1) {
        void import('react-toastify').then(setNotifications, () => {
          pending.current = 0
        })
      }
    },
    [add, notifications],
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
