'use client'

import { useState } from 'react'
import {
  flexRender,
  SortingState,
  getCoreRowModel,
  useReactTable,
  getPaginationRowModel,
  getSortedRowModel,
} from '@tanstack/react-table'

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { DataTablePagination } from '@/components/TablePagination'
import { columns, type AdminProductRow } from './columns'

const headerStyles: Record<string, string> = {
  name: 'max-lg:flex max-lg:items-center',
  price: '',
  edit: 'text-right max-lg:sr-only',
}

const cellStyles: Record<string, string> = {
  name: 'max-lg:col-span-2',
  price: 'max-lg:text-right',
}

export function DataTable({ data }: { data: AdminProductRow[] }) {
  const [sorting, setSorting] = useState<SortingState>([])

  const table = useReactTable({
    data,
    columns,
    getRowId: (product) => product.id.toString(),
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    autoResetPageIndex: false,
    onSortingChange: (updater) => {
      setSorting(updater)
      table.setPageIndex(0)
    },
    getSortedRowModel: getSortedRowModel(),
    state: { sorting },
  })

  return (
    <div className="overflow-hidden rounded-md border">
      <Table aria-label="Products" className="max-lg:block">
        <TableHeader className="bg-muted/50 max-lg:block">
          {table.getHeaderGroups().map((headerGroup) => (
            <TableRow
              key={headerGroup.id}
              className="max-lg:flex max-lg:items-center max-lg:justify-between"
            >
              {headerGroup.headers.map((header) => {
                return (
                  <TableHead
                    key={header.id}
                    className={headerStyles[header.id] ?? 'max-lg:sr-only'}
                  >
                    {header.isPlaceholder
                      ? null
                      : flexRender(
                          header.column.columnDef.header,
                          header.getContext(),
                        )}
                  </TableHead>
                )
              })}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody className="max-lg:block">
          {table.getRowModel().rows?.length ? (
            table.getRowModel().rows.map((row) => (
              <TableRow
                key={row.id}
                className="max-lg:grid max-lg:grid-cols-[minmax(0,1fr)_auto] max-lg:items-center max-lg:py-2"
              >
                {row.getVisibleCells().map((cell) => (
                  <TableCell
                    key={cell.id}
                    className={cellStyles[cell.column.id]}
                  >
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))
          ) : (
            <TableRow>
              <TableCell
                colSpan={table.getVisibleLeafColumns().length}
                className="h-24 text-center"
              >
                No products yet. Add a product to get started.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      <DataTablePagination table={table} />
    </div>
  )
}
