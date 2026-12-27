import ProductList, { FromPage } from '@/components/ProductList'
import { readFilters, type CatalogParams } from '@/lib/catalog-query'

const ProductsPage = async ({
  searchParams,
}: {
  searchParams: Promise<CatalogParams>
}) => (
  <main>
    <ProductList
      {...readFilters(await searchParams)}
      from={FromPage.Products}
    />
  </main>
)

export default ProductsPage
