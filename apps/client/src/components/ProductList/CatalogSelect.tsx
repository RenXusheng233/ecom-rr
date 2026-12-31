import { ChevronDown } from 'lucide-react'
import type { ComponentProps } from 'react'

export default function CatalogSelect({
  className = '',
  ...props
}: ComponentProps<'select'>) {
  return (
    <span className="relative inline-flex items-center">
      <select
        {...props}
        className={`h-11 min-w-16 cursor-pointer appearance-none rounded-md border border-gray-300 bg-white pr-9 pl-2.5 text-gray-900 hover:border-gray-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 lg:h-9 forced-colors:appearance-auto forced-colors:pr-2 ${className}`}
      />
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-2.5 size-4 text-gray-500 forced-colors:hidden"
      />
    </span>
  )
}
