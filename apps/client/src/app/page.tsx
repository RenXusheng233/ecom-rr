import { readFilters, type CatalogParams } from '@/lib/catalog-query'
import { listingMetadata } from '@/lib/seo'
import ProductList, { FromPage } from '@/components/ProductList'
import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'

type Props = { searchParams: Promise<CatalogParams> }

export const generateMetadata = async ({
  searchParams,
}: Props): Promise<Metadata> => listingMetadata('/', await searchParams)

const Homepage = async ({ searchParams }: Props) => {
  const { category } = readFilters(await searchParams)

  return (
    <main>
      <div className="relative my-6 flex aspect-5/3 items-center overflow-hidden rounded-xl bg-[#b83c0b] px-[6%] sm:aspect-5/2 xl:aspect-3/1">
        {/* Cover scales the 3:1 photo to 1.8 times the mobile frame width. */}
        <Image
          src="/off-duty.webp"
          alt=""
          fill
          sizes="(min-width: 1280px) 1152px, (min-width: 1024px) 922px, (min-width: 768px) 807px, (min-width: 640px) 692px, calc(180vw - 3.6rem)"
          loading="eager"
          fetchPriority="high"
          className="object-cover object-[63%_center]"
        />
        <div className="relative">
          <h1 className="text-[10vw] font-bold leading-[0.95] tracking-tight text-white sm:text-6xl lg:text-7xl xl:text-8xl">
            Off-duty
            <br />
            layers
          </h1>
          <Link
            href="/products"
            className="mt-4 inline-flex min-h-11 items-center rounded-full bg-white px-4 text-sm font-semibold text-gray-900 hover:bg-gray-100 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white md:mt-6 md:px-6"
          >
            View collection
          </Link>
        </div>
      </div>
      <ProductList category={category} from={FromPage.Home} />
    </main>
  )
}

export default Homepage
