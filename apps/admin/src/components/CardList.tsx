import { ChevronRight } from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'
import { Skeleton } from './ui/skeleton'

type CardListProps = {
  title: string
  href: '/orders' | '/products'
  emptyMessage: string
  items?: {
    id: number | string
    name: string
    price: string
    imageUrl?: string | null
  }[]
}

export default function CardList({
  title,
  href,
  emptyMessage,
  items,
}: CardListProps) {
  return (
    <section className="min-w-0 rounded-xl border bg-card px-4 sm:px-6">
      <div className="flex items-center justify-between gap-2 py-4">
        <h2 className="font-semibold">{title}</h2>
        <Link
          href={href}
          className="inline-flex items-center gap-1 rounded-sm py-1 text-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          View all
          <span className="sr-only">
            {href === '/orders' ? ' orders' : ' products'}
          </span>
          <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
      {items?.length === 0 ? (
        <p className="border-t py-8 text-sm text-muted-foreground">
          {emptyMessage}
        </p>
      ) : (
        <ul className="divide-y border-t pb-2">
          {items
            ? items.map(({ id, name, price, imageUrl }) => (
                <li
                  key={id}
                  className="flex min-h-16 items-center gap-3 py-3 text-sm"
                >
                  {imageUrl && (
                    <Image
                      src={imageUrl}
                      alt=""
                      width={40}
                      height={40}
                      className="size-10 shrink-0 rounded-md bg-muted object-contain"
                    />
                  )}
                  <span className="min-w-0 flex-1 wrap-anywhere" title={name}>
                    {name}
                  </span>
                  <span className="shrink-0 font-medium tabular-nums">
                    {price}
                  </span>
                </li>
              ))
            : [1, 2, 3].map((row) => (
                <li
                  key={row}
                  aria-hidden="true"
                  className="flex h-16 items-center gap-3"
                >
                  {href === '/products' && (
                    <Skeleton className="size-10 shrink-0 motion-reduce:animate-none" />
                  )}
                  <Skeleton className="h-4 w-1/2 motion-reduce:animate-none" />
                  <Skeleton className="ml-auto h-4 w-14 motion-reduce:animate-none" />
                </li>
              ))}
        </ul>
      )}
    </section>
  )
}
