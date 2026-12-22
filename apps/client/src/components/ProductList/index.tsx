import { ProductType } from '@repo/types'
import Link from 'next/link'
import { Suspense } from 'react'
import Categories from './Categories'
import ProductCard from './ProductCard'
import Filter from './Filter'
import { fetchCategories } from '@/lib/categories'
import { catalogOrigin } from '@/lib/catalog-api'
import { CATEGORY, getCategoryQueryParam, isAllCategory } from './category'

const HOME_PAGE_PRODUCTS_LIMIT = 8

export enum FromPage {
  Home = 'home',
  Products = 'products',
}

interface ProductsParams {
  category?: string
  sort?: string
  search?: string
  from: FromPage
}

const fetchProducts = async ({
  category,
  sort,
  search,
  from,
}: ProductsParams) => {
  const sortParam = `sort=${sort || 'newest'}`
  const categoryParam = getCategoryQueryParam(category)
  const searchParam = search ? `&search=${search}` : ''
  const fromParam =
    from === FromPage.Home ? `&limit=${HOME_PAGE_PRODUCTS_LIMIT}` : ''

  const res = await fetch(
    `${catalogOrigin}/products?${sortParam}${categoryParam}${searchParam}${fromParam}`,
  )

  const products: ProductType[] = await res.json()
  return products
}

const ProductList = async ({
  category,
  sort,
  search,
  from,
}: ProductsParams) => {
  // TODO: LOADING
  const [products, categories] = await Promise.all([
    fetchProducts({ category, sort, search, from }),
    fetchCategories(catalogOrigin).catch(() => null),
  ])
  const hasCategory = category && !isAllCategory(category)

  return (
    <div className="w-full">
      <Suspense fallback={null}>
        <Categories categories={categories ?? []} />
      </Suspense>
      {categories === null ? (
        <p role="status" className="mb-4 text-sm text-gray-500">
          Categories are temporarily unavailable. You can still browse all
          products.
        </p>
      ) : null}
      {products.length === 0 ? (
        <div className="py-12 text-center">
          <p role="status" className="font-medium">
            {search
              ? 'No products match your search.'
              : hasCategory
                ? 'This category has no products available right now.'
                : 'No products are available right now.'}
          </p>
          {(hasCategory || search) && (
            <Link
              href="/products"
              className="mt-4 inline-block rounded-md bg-gray-900 px-4 py-2 text-sm text-white hover:bg-gray-700"
            >
              Browse all products
            </Link>
          )}
        </div>
      ) : (
        <>
          {from === FromPage.Products && (
            <Suspense fallback={null}>
              <Filter />
            </Suspense>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-12">
            {products.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
          {from === FromPage.Home && (
            <Link
              href={
                hasCategory
                  ? `/products?${CATEGORY}=${encodeURIComponent(category)}`
                  : '/products'
              }
              className="flex justify-end mt-4 underline text-sm text-gray-500"
            >
              View all products
            </Link>
          )}
        </>
      )}
    </div>
  )
}

export default ProductList
