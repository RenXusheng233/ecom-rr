import BrandLink from '@/components/BrandLink'
import Link from 'next/link'
import SearchBar from './Searchbar'
import ShoppingCartIcon from './ShoppingCartIcon'
import AccountMenu from './AccountMenu'
import { Suspense } from 'react'

const Navbar = () => {
  return (
    <nav
      aria-label="Main"
      className="flex w-full flex-wrap items-center justify-between gap-y-4 border-b border-gray-200 pb-4"
    >
      <div className="flex items-center gap-5 sm:mr-4">
        <BrandLink />
        <Link
          href="/products"
          className="py-2 text-sm font-medium underline-offset-4 hover:underline"
        >
          Shop
        </Link>
      </div>
      <Suspense fallback={null}>
        <SearchBar />
      </Suspense>
      <div className="flex items-center gap-6">
        <ShoppingCartIcon />
        <AccountMenu />
      </div>
    </nav>
  )
}

export default Navbar
