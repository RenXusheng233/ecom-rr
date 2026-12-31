import { ALL_CATEGORIES_SLUG } from '@repo/types/category'
import type { ProductType } from '@repo/types'

export type CatalogParams = Record<string, string | string[] | undefined>
export type Filters = { category?: string; sort?: string; search?: string }

export const isAllCategory = (category?: string) =>
  category?.toLowerCase() === ALL_CATEGORIES_SLUG

export function readFilters(params: CatalogParams | URLSearchParams) {
  function first(key: string) {
    if (params instanceof URLSearchParams) return params.get(key) ?? undefined
    const value = params[key]
    return Array.isArray(value) ? value[0] : value
  }
  const category = first('category')
  const sort = first('sort')
  return {
    category: category && !isAllCategory(category) ? category : undefined,
    search: first('search')?.trim() || undefined,
    sort:
      sort === 'asc' || sort === 'desc' || sort === 'oldest' ? sort : 'newest',
  }
}

export function catalogQuery(filters: Filters) {
  const { category, search, sort } = readFilters(filters)
  const params = new URLSearchParams()
  if (category) params.set('category', category)
  if (search) params.set('search', search)
  if (sort !== 'newest') params.set('sort', sort)
  return params
}

export function catalogPath(path: string, filters: Filters) {
  const params = catalogQuery(filters)
  return params.size ? `${path}?${params}` : path
}

export function resolveVariant(
  product: Pick<ProductType, 'sizes' | 'colors'>,
  size: string | null,
  color: string | null,
) {
  return {
    selectedSize:
      size && product.sizes.includes(size) ? size : product.sizes[0]!,
    selectedColor:
      color && product.colors.includes(color) ? color : product.colors[0]!,
  }
}

export function productPath(
  product: Pick<ProductType, 'id' | 'sizes' | 'colors'>,
  size: string,
  color: string,
) {
  const path = `/products/${product.id}`
  if (size === product.sizes[0] && color === product.colors[0]) return path
  return `${path}?${new URLSearchParams({ size, color })}`
}
