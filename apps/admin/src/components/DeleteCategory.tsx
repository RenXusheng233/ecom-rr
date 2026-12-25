'use client'

import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import type { AdminCategoryType } from '@repo/types'
import { useCatalogWrite } from '@/hooks/use-admin-api'
import { toast } from 'react-toastify'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from './ui/sheet'
import { Button } from './ui/button'

export default function DeleteCategory({
  category,
}: {
  category: AdminCategoryType
}) {
  const [open, setOpen] = useState(false)
  const write = useCatalogWrite()
  const hasProducts = category.productCount > 0
  const mutation = useMutation({
    mutationFn: async () => {
      await write(`/categories/${category.id}`, { method: 'DELETE' })
    },
    onSuccess: () => {
      toast.success('Category deleted successfully')
      setOpen(false)
    },
    onError: (error) => {
      toast.error(error.message)
    },
  })

  return (
    <Sheet
      open={open}
      onOpenChange={(nextOpen) => {
        if (mutation.isPending) return
        if (nextOpen) mutation.reset()
        setOpen(nextOpen)
      }}
    >
      <SheetTrigger asChild>
        <Button
          variant="destructive"
          size="sm"
          disabled={hasProducts}
          aria-label={`Delete ${category.name}`}
          title={
            hasProducts
              ? 'Move products before deleting this category.'
              : undefined
          }
        >
          Delete
        </Button>
      </SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Delete {category.name}?</SheetTitle>
          <SheetDescription>
            This permanently deletes the category ({category.slug}). This action
            cannot be undone.
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-4 px-4">
          {hasProducts ? (
            <p role="alert" className="text-sm text-destructive">
              This category still has products. Move them to another category
              before deleting it.
            </p>
          ) : null}
          {mutation.error ? (
            <p role="alert" className="text-sm text-destructive">
              {mutation.error.message}
            </p>
          ) : null}
          <div className="flex gap-2">
            <Button
              variant="outline"
              disabled={mutation.isPending}
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={mutation.isPending || hasProducts}
              onClick={() => mutation.mutate()}
            >
              {mutation.isPending ? 'Deleting...' : 'Delete category'}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
