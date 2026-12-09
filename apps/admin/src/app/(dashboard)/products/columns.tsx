'use client'

import { ColumnDef } from '@tanstack/react-table'
import { ArrowUpDown, MoreHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Checkbox } from '@/components/ui/checkbox'
import Link from 'next/link'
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
> &
  Partial<Pick<AdminProductType, 'stripeSyncStatus' | 'stripeSyncError'>> & {
    archivedAt?: string | null
  }

export const createColumns = (
  onDelete: (product: AdminProductRow) => void,
): ColumnDef<AdminProductRow>[] => [
  {
    id: 'select',
    header: ({ table }) => (
      <Checkbox
        checked={
          table.getIsAllPageRowsSelected() ||
          (table.getIsSomePageRowsSelected() && 'indeterminate')
        }
        onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
        aria-label="Select all"
      />
    ),
    cell: ({ row }) => (
      <Checkbox
        checked={row.getIsSelected()}
        onCheckedChange={(value) => row.toggleSelected(!!value)}
        aria-label="Select row"
      />
    ),
  },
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
  {
    accessorKey: 'stripeSyncStatus',
    header: 'Stripe',
    cell: ({ row }) => {
      const product = row.original
      const color =
        product.stripeSyncStatus === 'SYNCED'
          ? 'text-green-600'
          : product.stripeSyncStatus === 'FAILED'
            ? 'text-red-600'
            : 'text-amber-600'

      return (
        <span className={color} title={product.stripeSyncError ?? undefined}>
          {product.stripeSyncStatus}
        </span>
      )
    },
  },
  {
    id: 'actions',
    cell: ({ row }) => {
      const product = row.original

      return (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="h-8 w-8 p-0">
              <span className="sr-only">Open menu</span>
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>Actions</DropdownMenuLabel>
            <DropdownMenuItem
              onClick={() =>
                navigator.clipboard.writeText(product.id.toString())
              }
            >
              Copy Product ID
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem>
              <Link href={`/products/${product.id}`}>View Product</Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => onDelete(product)}
            >
              Delete Product
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )
    },
  },
]
