import type { Product, Category } from '@repo/product-db'
export type ProductType = Product

export type AdminProductType = ProductType & {
  category: Pick<Category, 'id' | 'name' | 'slug'>
}

export type StripeProductType = {
  id: string
  name: string
  price: number
}

export type CategoryType = Category

export type AdminCategoryType = CategoryType & { productCount: number }

export * from './product-form'
