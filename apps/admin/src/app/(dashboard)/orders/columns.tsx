'use client'

import { cn } from '@/lib/utils'
import { ColumnDef } from '@tanstack/react-table'
import { ArrowUpDown, MoreHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { OrderListItem } from '@repo/types'

export const columns: ColumnDef<OrderListItem>[] = [
  { accessorKey: 'orderId', header: 'Order ID' },
  {
    accessorKey: 'userId',
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        >
          Customer ID
          <ArrowUpDown className="ml-2 h-4 w-4" />
        </Button>
      )
    },
  },
  {
    accessorKey: 'amountTotal',
    header: 'Amount',
    cell: ({ row }) => {
      const { amountTotal, amountRefunded, currency } = row.original
      const formatter = new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: currency.toUpperCase(),
      })

      return (
        <div>
          <div className="font-medium">
            {formatter.format(amountTotal / 100)}
          </div>
          {amountRefunded > 0 && (
            <div className="text-xs text-muted-foreground">
              Refunded {formatter.format(amountRefunded / 100)}
            </div>
          )}
        </div>
      )
    },
  },
  {
    accessorKey: 'paymentStatus',
    header: 'Payment',
    cell: ({ row }) => {
      const status: OrderListItem['paymentStatus'] =
        row.getValue('paymentStatus')
      return (
        <div
          className={cn(
            `p-1 rounded-md w-max text-xs`,
            ['CREATING', 'OPEN', 'PROCESSING'].includes(status) &&
              'bg-yellow-500/40',
            status === 'SUCCEEDED' && 'bg-green-500/40',
            ['FAILED', 'CANCELED', 'EXPIRED'].includes(status) &&
              'bg-red-500/40',
          )}
        >
          {status}
        </div>
      )
    },
  },
  {
    accessorKey: 'updatedAt',
    header: 'Updated',
    cell: ({ row }) => new Date(row.original.updatedAt).toLocaleString('en-US'),
  },
  {
    id: 'actions',
    cell: ({ row }) => {
      const order = row.original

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
              onClick={() => navigator.clipboard.writeText(order.orderId)}
            >
              Copy Order ID
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )
    },
  },
]
