import ProductList, { FromPage } from '@/components/ProductList'
import { readFilters, type CatalogParams } from '@/lib/catalog-query'
import { listingMetadata } from '@/lib/seo'
import type { Metadata } from 'next'

type Props = { searchParams: Promise<CatalogParams> }

export const generateMetadata = async ({
  searchParams,
}: Props): Promise<Metadata> => listingMetadata('/products', await searchParams)

const ProductsPage = async ({ searchParams }: Props) => (
  <main>
    <h1 className="sr-only">Browse the TrendRR collection</h1>
    <ProductList
      {...readFilters(await searchParams)}
      from={FromPage.Products}
    />
  </main>
)

export default ProductsPage
