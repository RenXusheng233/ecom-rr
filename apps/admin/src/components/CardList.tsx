import Image from 'next/image'
import { Card, CardContent, CardFooter, CardTitle } from './ui/card'
import { Skeleton } from './ui/skeleton'

type CardListProps = {
  title: string
  emptyMessage: string
  showImagePlaceholder?: boolean
  items?: {
    id: number | string
    name: string
    price: string
    imageUrl?: string | null
  }[]
}

export default function CardList({
  title,
  emptyMessage,
  items,
  showImagePlaceholder,
}: CardListProps) {
  return (
    <div>
      <h2 className="text-lg font-medium mb-6">{title}</h2>
      {items?.length === 0 && (
        <p className="text-sm text-muted-foreground">{emptyMessage}</p>
      )}
      <div className="flex flex-col gap-2">
        {items
          ? items.map(({ id, name, price, imageUrl }) => (
              <Card
                key={id}
                className="flex-row items-center justify-between gap-4 p-4"
              >
                {imageUrl && (
                  <div className="relative size-12 shrink-0 overflow-hidden rounded-sm">
                    <Image
                      src={imageUrl}
                      alt=""
                      fill
                      sizes="48px"
                      className="object-cover"
                    />
                  </div>
                )}
                <CardContent className="min-w-0 flex-1 p-0">
                  <CardTitle
                    className="truncate text-sm font-medium"
                    title={name}
                  >
                    {name}
                  </CardTitle>
                </CardContent>
                <CardFooter className="shrink-0 p-0">{price}</CardFooter>
              </Card>
            ))
          : [1, 2, 3].map((row) => (
              <Card
                key={row}
                aria-hidden="true"
                className="flex-row items-center justify-between gap-4 p-4"
              >
                {showImagePlaceholder && (
                  <Skeleton className="size-12 shrink-0 rounded-sm bg-muted motion-reduce:animate-none" />
                )}
                <CardContent className="min-w-0 flex-1 p-0">
                  <Skeleton className="h-4 w-3/4 bg-muted motion-reduce:animate-none" />
                </CardContent>
                <CardFooter className="shrink-0 p-0">
                  <Skeleton className="h-4 w-12 bg-muted motion-reduce:animate-none" />
                </CardFooter>
              </Card>
            ))}
      </div>
    </div>
  )
}
