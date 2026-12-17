'use client'

import { useState } from 'react'
import { useAdminSession } from './providers/AdminSessionProvider'
import { useQuery } from '@tanstack/react-query'
import { ProductFormSchema } from '@repo/types/product-form'
import { useAdminRequest } from '@/hooks/use-admin-api'
import ProductForm from './ProductForm'
import { Button } from './ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from './ui/sheet'

function EditProductContent({
  id,
  onSaved,
  onSavingChange,
}: {
  id: number
  onSaved: () => void
  onSavingChange: (saving: boolean) => void
}) {
  const { session } = useAdminSession()
  const request = useAdminRequest()
  const product = useQuery({
    queryKey: ['admin', session.sessionId, 'product', id],
    queryFn: async ({ signal }) => {
      const response = await request(`/products/admin/${id}`, { signal })
      const {
        name,
        shortDescription,
        description,
        price,
        categorySlug,
        sizes,
        colors,
        images,
      } = await response.json()
      const fields = ProductFormSchema.safeParse({
        name,
        shortDescription,
        description,
        price,
        categorySlug,
        sizes,
        colors,
        images,
      })
      if (!fields.success)
        throw new Error('This product could not be opened for editing')
      return fields.data
    },
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

  if (product.data) {
    return (
      <ProductForm
        product={{ id, fields: product.data }}
        onSaved={onSaved}
        onSavingChange={onSavingChange}
      />
    )
  }

  return (
    <SheetContent>
      <SheetHeader>
        <SheetTitle>Edit Product</SheetTitle>
        <SheetDescription>
          {product.isFetching ? 'Loading product...' : product.error?.message}
        </SheetDescription>
      </SheetHeader>
      {product.isError && !product.isFetching && (
        <Button
          className="mx-4 self-start"
          variant="outline"
          onClick={() => void product.refetch()}
        >
          Try again
        </Button>
      )}
    </SheetContent>
  )
}

export default function EditProduct({
  id,
  name,
}: {
  id: number
  name: string
}) {
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)

  return (
    <Sheet
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen || !saving) setOpen(nextOpen)
      }}
    >
      <SheetTrigger asChild>
        <Button variant="outline" size="sm" aria-label={`Edit ${name}`}>
          Edit
        </Button>
      </SheetTrigger>
      {open && (
        <EditProductContent
          id={id}
          onSaved={() => setOpen(false)}
          onSavingChange={setSaving}
        />
      )}
    </Sheet>
  )
}
