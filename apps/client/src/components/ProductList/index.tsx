import { fetchProducts } from '@/lib/product'
import { catalogPath, type Filters } from '@/lib/catalog-query'
import CatalogUnavailable from '../CatalogUnavailable'
import Link from 'next/link'
import { Suspense } from 'react'
import Categories from './Categories'
import ProductCard from './ProductCard'
import Filter from './Filter'
import { fetchCategories } from '@/lib/categories'
import { catalogOrigin } from '@/lib/catalog-api'

const HOME_PAGE_PRODUCTS_LIMIT = 8

export enum FromPage {
  Home = 'home',
  Products = 'products',
}

const ProductList = async ({
  from,
  ...filters
}: Filters & { from: FromPage }) => {
  const { category, search } = filters
  const [products, categories] = await Promise.all([
    fetchProducts(
      filters,
      from === FromPage.Home ? HOME_PAGE_PRODUCTS_LIMIT : undefined,
    ).catch(() => null),
    fetchCategories(catalogOrigin).catch(() => null),
  ])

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
      {products === null ? (
        <CatalogUnavailable />
      ) : products.length === 0 ? (
        <div className="py-12 text-center">
          <p role="status" className="font-medium">
            {search
              ? 'No products match your search.'
              : category
                ? 'This category has no products available right now.'
                : 'No products are available right now.'}
          </p>
          {(category || search) && (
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
              href={catalogPath('/products', { category })}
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
