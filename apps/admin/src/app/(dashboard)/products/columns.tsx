'use client'

import { ColumnDef } from '@tanstack/react-table'
import { ArrowUpDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import Image from 'next/image'
import type { AdminProductType } from '@repo/types'
import EditProduct from '@/components/EditProduct'
import ProductArchiveAction from '@/components/ProductArchiveAction'

export type AdminProductRow = Pick<
  AdminProductType,
  | 'id'
  | 'name'
  | 'images'
  | 'colors'
  | 'price'
  | 'shortDescription'
  | 'category'
  | 'archivedAt'
>

export const columns: ColumnDef<AdminProductRow>[] = [
  {
    accessorKey: 'name',
    header: 'Product',
    cell: ({ row }) => {
      const { images, colors, name, shortDescription } = row.original
      const image = images[colors[0] ?? '']
      return (
        <div className="flex items-center gap-3 whitespace-normal">
          {image && (
            <Image
              src={image}
              alt=""
              width={44}
              height={52}
              className="h-13 w-11 shrink-0 rounded-md bg-muted object-cover"
            />
          )}
          <div className="max-w-sm min-w-0 wrap-anywhere">
            <p className="font-medium">{name}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {shortDescription}
            </p>
          </div>
        </div>
      )
    },
  },
  {
    accessorKey: 'category.name',
    header: 'Category',
    cell: ({ row }) => (
      <div className="max-w-48 whitespace-normal wrap-anywhere">
        <p>{row.original.category.name}</p>
        <p className="text-xs text-muted-foreground">
          {row.original.category.slug}
        </p>
      </div>
    ),
  },
  {
    accessorKey: 'price',
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        >
          Price
          <ArrowUpDown className="ml-2 h-4 w-4" />
        </Button>
      )
    },
    cell: ({ row }) => (
      <div className="font-medium tabular-nums lg:px-3">
        ${row.original.price.toFixed(2)}
      </div>
    ),
  },
  {
    id: 'catalogStatus',
    header: 'Status',
    cell: ({ row }) =>
      row.original.archivedAt ? (
        <Badge variant="secondary">Archived</Badge>
      ) : (
        <Badge variant="outline">Active</Badge>
      ),
  },
  {
    id: 'edit',
    header: 'Actions',
    cell: ({ row: { original: product } }) => (
      <div className="flex justify-end gap-2">
        <EditProduct id={product.id} name={product.name} />
        <ProductArchiveAction
          id={product.id}
          name={product.name}
          archived={Boolean(product.archivedAt)}
        />
      </div>
    ),
  },
]
