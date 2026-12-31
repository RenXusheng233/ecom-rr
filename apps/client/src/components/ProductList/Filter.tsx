'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { catalogPath, readFilters } from '@/lib/catalog-query'
import CatalogSelect from './CatalogSelect'

const options = [
  {
    label: 'Newest',
    value: 'newest',
  },
  {
    label: 'Oldest',
    value: 'oldest',
  },
  {
    label: 'Price: Low to High',
    value: 'asc',
  },
  {
    label: 'Price: High to Low',
    value: 'desc',
  },
]

const Filter = () => {
  const searchParams = useSearchParams()
  const filters = readFilters(searchParams)
  const router = useRouter()
  const pathname = usePathname()

  const handleChange = (val: string) => {
    router.push(catalogPath(pathname, { ...filters, sort: val }), {
      scroll: false,
    })
  }

  return (
    <div className="flex items-center justify-end gap-2 text-sm text-gray-500 my-6">
      <label htmlFor="sort">Sort by:</label>
      <CatalogSelect
        className="lg:h-9"
        name="sort"
        value={filters.sort}
        id="sort"
        onChange={(e) => handleChange(e.target.value)}
      >
        {options.map(({ label, value }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </CatalogSelect>
    </div>
  )
}

export default Filter
