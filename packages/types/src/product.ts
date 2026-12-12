export type ProductType = {
  id: number
  name: string
  shortDescription: string
  description: string
  price: number
  sizes: string[]
  colors: string[]
  images: Record<string, string>
  categorySlug: string
  createdAt: string
  updatedAt: string
}

export type CategoryType = {
  id: number
  name: string
  slug: string
}

export type AdminProductType = ProductType & {
  category: CategoryType
  archivedAt: string | null
}

export type StripeProductType = {
  id: string
  name: string
  price: number
}

export type AdminCategoryType = CategoryType & { productCount: number }
