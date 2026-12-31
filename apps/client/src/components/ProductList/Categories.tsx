'use client'

import {
  Footprints,
  Glasses,
  Briefcase,
  Shirt,
  ShoppingBasket,
  Hand,
  Venus,
  type LucideIcon,
} from 'lucide-react'
import type { CategoryType } from '@repo/types'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { ALL_CATEGORIES_SLUG as ALL } from '@repo/types/category'
import { catalogPath, isAllCategory, readFilters } from '@/lib/catalog-query'

const categoryIcons = new Map<string, LucideIcon>([
  ['t-shirts', Shirt],
  ['shoes', Footprints],
  ['accessories', Glasses],
  ['bags', Briefcase],
  ['dresses', Venus],
  ['jackets', Shirt],
  ['gloves', Hand],
])

const Categories = ({ categories }: { categories: CategoryType[] }) => {
  const searchParams = useSearchParams()
  const current = readFilters(searchParams)
  const selectedCategory = current.category ?? ALL
  const router = useRouter()
  const pathname = usePathname()
  const options = [
    { name: 'All', Icon: ShoppingBasket, slug: ALL },
    ...categories
      .filter(({ slug }) => !isAllCategory(slug))
      .map(({ name, slug }) => ({
        name,
        Icon: categoryIcons.get(slug.toLowerCase()) ?? ShoppingBasket,
        slug,
      })),
  ]

  const handleClick = (val: string) => {
    const filters =
      pathname === '/products'
        ? { ...current, category: val }
        : { category: val }
    router.push(catalogPath(pathname, filters), { scroll: false })
  }

  return (
    <div className="mb-4 grid grid-cols-2 gap-2 rounded-lg bg-gray-200 p-2 text-sm md:grid-cols-4 lg:text-base xl:grid-cols-8">
      {options.map(({ name, Icon, slug }) => (
        <button
          type="button"
          aria-pressed={slug === selectedCategory}
          className={`flex cursor-pointer items-center justify-center gap-2 rounded-md px-2 py-1 lg:min-h-10
                      ${slug === selectedCategory ? 'bg-white' : 'text-gray-500 lg:text-gray-700 lg:hover:bg-white/60'}`}
          key={slug}
          onClick={() => handleClick(slug)}
        >
          <Icon className="size-4 lg:size-4.5 lg:shrink-0" />
          {name}
        </button>
      ))}
    </div>
  )
}

export default Categories
