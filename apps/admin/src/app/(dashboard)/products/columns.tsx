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
> & {
  archivedAt: string | null
}

export const columns: ColumnDef<AdminProductRow>[] = [
  {
    accessorKey: 'image',
    header: 'Image',
    cell: ({ row }) => {
      const product = row.original

      return (
        <div className="w-9 h-9 relative">
          <Image
            src={
              (product?.images as Record<string, string>)?.[
                product.colors[0] || ''
              ] || ''
            }
            alt={product.name}
            fill
            sizes="auto"
            loading="eager"
            className="rounded object-cover"
          />
        </div>
      )
    },
  },
  {
    accessorKey: 'name',
    header: 'Name',
  },
  {
    accessorKey: 'category.name',
    header: 'Category',
    cell: ({ row }) => (
      <div>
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
    cell: ({ row }) => <div className="px-8">{row.getValue('price')}</div>,
  },
  {
    accessorKey: 'shortDescription',
    header: 'Description',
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
      <div className="flex gap-2">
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
