'use client'

import { catalogPath, readFilters } from '@/lib/catalog-query'
import { Search } from 'lucide-react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'

const SearchBar = () => {
  const params = useSearchParams()
  const pathname = usePathname()
  const router = useRouter()
  const filters = readFilters(params)
  const category =
    pathname === '/' || pathname === '/products' ? filters.category : undefined
  const sort = pathname === '/products' ? filters.sort : undefined

  return (
    <form
      role="search"
      action="/products"
      onSubmit={(event) => {
        event.preventDefault()
        const search = String(
          new FormData(event.currentTarget).get('search') ?? '',
        )
        router.push(catalogPath('/products', { category, sort, search }))
      }}
      className="order-last flex w-full items-center gap-2 rounded-md ring-1 ring-gray-200 px-2 py-1 shadow-md focus-within:ring-gray-500 sm:order-none sm:ml-auto sm:mr-6 sm:w-56"
    >
      <input
        key={pathname + '?' + params}
        type="search"
        name="search"
        aria-label="Search products"
        defaultValue={pathname === '/products' ? filters.search : ''}
        placeholder="Search products"
        className="min-w-0 flex-1 text-base outline-0 sm:text-sm"
      />
      <button
        type="submit"
        aria-label="Submit search"
        className="cursor-pointer p-2 text-gray-600"
      >
        <Search className="w-4 h-4" />
      </button>
    </form>
  )
}

export default SearchBar
