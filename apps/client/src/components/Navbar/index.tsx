import BrandLink from '@/components/BrandLink'
import Link from 'next/link'
import SearchBar from './Searchbar'
import { Bell, Home } from 'lucide-react'
import ShoppingCartIcon from './ShoppingCartIcon'
import AccountMenu from './AccountMenu'
import { Suspense } from 'react'

const Navbar = () => {
  return (
    <nav className="w-full flex flex-wrap items-center justify-between gap-y-4 border-b border-gray-200 pb-4">
      <BrandLink />
      <Suspense fallback={null}>
        <SearchBar />
      </Suspense>
      <div className="flex items-center gap-6">
        <Link href="/">
          <Home className="w-4 h-4 text-gray-600" />
        </Link>
        <Link href="/">
          <Bell className="w-4 h-4 text-gray-600" />
        </Link>
        <ShoppingCartIcon />
        <AccountMenu />
      </div>
    </nav>
  )
}

export default Navbar
