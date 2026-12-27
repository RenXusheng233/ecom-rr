import { addCartItem, sameVariant } from '@/lib/cart'
import { CartStoreActionsType, CartStoreStateType } from '@/types'
import { storeApiCartScope } from '@/lib/catalog-api'
import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'

const useCartStore = create<CartStoreStateType & CartStoreActionsType>()(
  persist(
    (set) => ({
      hasHydrated: false,
      cart: [],
      addToCart: (product) =>
        set((state) => ({ cart: addCartItem(state.cart, product) })),
      acceptCartPrices: (cart) => set({ cart }),
      removeFromCart: (product) =>
        set((state) => ({
          cart: state.cart.filter((item) => !sameVariant(item, product)),
        })),
      clearCart: () => set({ cart: [] }),
    }),
    {
      name: `${storeApiCartScope}:cart`,
      storage: createJSONStorage(() => localStorage),
      onRehydrateStorage: () => (state) => {
        if (state) {
          state.hasHydrated = true
        }
      },
    },
  ),
)

export default useCartStore
