'use client'

import { useState } from 'react'
import { Plus } from 'lucide-react'
import AddCategory from './AddCategory'
import ProductForm from './ProductForm'
import { Button } from './ui/button'
import { Sheet, SheetTrigger } from './ui/sheet'
import { SidebarMenuButton } from './ui/sidebar'

export default function CreateCatalogItem({
  item,
  sidebar = false,
}: {
  item: 'product' | 'category'
  sidebar?: boolean
}) {
  const [open, setOpen] = useState(false)
  const label = item === 'product' ? 'Add product' : 'Add category'
  const close = () => setOpen(false)

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        {sidebar ? (
          <SidebarMenuButton tooltip={label}>
            <Plus /> <span>{label}</span>
          </SidebarMenuButton>
        ) : (
          <Button>
            <Plus /> {label}
          </Button>
        )}
      </SheetTrigger>
      {open &&
        (item === 'product' ? (
          <ProductForm onSaved={close} />
        ) : (
          <AddCategory onSaved={close} />
        ))}
    </Sheet>
  )
}
