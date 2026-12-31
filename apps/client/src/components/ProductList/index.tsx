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

type Props = Filters & { from: FromPage }
const grid = 'grid grid-cols-1 gap-12 sm:grid-cols-2 xl:grid-cols-4'

async function CategoryBar() {
  const categories = await fetchCategories(catalogOrigin).catch(() => null)
  return (
    <>
      <Categories categories={categories ?? []} />
      {categories === null ? (
        <p role="status" className="mb-4 text-sm text-gray-500">
          Categories are temporarily unavailable. You can still browse all
          products.
        </p>
      ) : null}
    </>
  )
}

async function ProductResults({ from, ...filters }: Props) {
  const { category, search } = filters
  const products = await fetchProducts(
    filters,
    from === FromPage.Home ? HOME_PAGE_PRODUCTS_LIMIT : undefined,
  ).catch(() => null)

  if (products === null) return <CatalogUnavailable />
  if (products.length === 0) {
    return (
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
    )
  }

  return (
    <>
      {from === FromPage.Products && <Filter />}
      <div className={grid}>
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
  )
}

function ProductSkeleton({ from }: Pick<Props, 'from'>) {
  return (
    <div
      role="status"
      aria-label="Loading products"
      className="motion-safe:animate-pulse"
    >
      {from === FromPage.Products && (
        <div className="my-6 ml-auto h-11 w-56 rounded-md bg-gray-100 lg:h-9" />
      )}
      <div className={grid}>
        {[1, 2, 3, 4].map((id) => (
          <div key={id} className="overflow-hidden rounded-lg">
            <div className="aspect-2/3 bg-gray-100" />
            <div className="space-y-4 p-4">
              <div className="h-5 w-3/4 rounded bg-gray-200" />
              <div className="h-4 rounded bg-gray-100" />
              <div className="h-4 w-1/3 rounded bg-gray-100" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function ProductList(props: Props) {
  return (
    <div className="w-full">
      <Suspense
        fallback={
          <div
            role="status"
            aria-label="Loading categories"
            className="mb-4 h-38 rounded-lg bg-gray-100 motion-safe:animate-pulse md:h-20 lg:h-26 xl:h-14"
          />
        }
      >
        <CategoryBar />
      </Suspense>
      <Suspense fallback={<ProductSkeleton from={props.from} />}>
        <ProductResults {...props} />
      </Suspense>
    </div>
  )
}
