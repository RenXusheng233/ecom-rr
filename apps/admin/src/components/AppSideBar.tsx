'use client'

import { useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import {
  Calendar,
  CircleAlert,
  Home,
  Inbox,
  ListTree,
  Plus,
  Search,
  Settings,
  Shirt,
  ShoppingBasket,
  Users,
} from 'lucide-react'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
} from './ui/sidebar'
import AdminAccountMenu from './AdminAccountMenu'
import { Sheet, SheetTrigger } from './ui/sheet'
import AddOrder from './AddOrder'
import AddCategory from './AddCategory'
import ProductForm from './ProductForm'

// Menu items.
const items = [
  {
    title: 'Home',
    url: '/',
    icon: Home,
  },
  {
    title: 'Users',
    url: '/users',
    icon: Users,
  },
  {
    title: 'Inbox',
    url: '#',
    icon: Inbox,
  },
  {
    title: 'Calendar',
    url: '#',
    icon: Calendar,
  },
  {
    title: 'Search',
    url: '#',
    icon: Search,
  },
  {
    title: 'Settings',
    url: '#',
    icon: Settings,
  },
]

// Header
const renderHeader = () => (
  <SidebarHeader className="py-4">
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton asChild>
          <Link href="/">
            <Image
              src="/logo.svg"
              alt="logo"
              width={16}
              height={16}
              loading="eager"
              className="rounded-full"
            />
            <span>RR Dev</span>
          </Link>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  </SidebarHeader>
)

// Application
const renderApplicationGroup = () => (
  <SidebarGroup>
    <SidebarGroupLabel>Application</SidebarGroupLabel>
    <SidebarGroupContent>
      <SidebarMenu>
        {items.map((item) => (
          <SidebarMenuItem key={item.title}>
            <SidebarMenuButton asChild>
              <Link href={item.url}>
                <item.icon />
                <span>{item.title}</span>
              </Link>
            </SidebarMenuButton>
            {item.title === 'Inbox' && <SidebarMenuBadge>24</SidebarMenuBadge>}
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </SidebarGroupContent>
  </SidebarGroup>
)

function ProductsGroup() {
  const [open, setOpen] = useState<'product' | 'category' | null>(null)
  const close = () => setOpen(null)
  return (
    <SidebarGroup>
      <SidebarGroupLabel>Products</SidebarGroupLabel>
      <SidebarGroupAction onClick={() => setOpen('product')}>
        <Plus /> <span className="sr-only">Create product</span>
      </SidebarGroupAction>
      <SidebarGroupContent>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild>
              <Link href="/products">
                <Shirt />
                See All Products
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton asChild>
              <Link href="/categories">
                <ListTree />
                See All Categories
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <SidebarMenu>
          <SidebarMenuItem>
            <Sheet
              open={open === 'product'}
              onOpenChange={(show) => setOpen(show ? 'product' : null)}
            >
              <SheetTrigger asChild>
                <SidebarMenuButton>
                  <Plus />
                  Add Product
                </SidebarMenuButton>
              </SheetTrigger>
              {open === 'product' && <ProductForm onSaved={close} />}
            </Sheet>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <Sheet
              open={open === 'category'}
              onOpenChange={(show) => setOpen(show ? 'category' : null)}
            >
              <SheetTrigger asChild>
                <SidebarMenuButton>
                  <Plus />
                  Add Category
                </SidebarMenuButton>
              </SheetTrigger>
              {open === 'category' && <AddCategory onSaved={close} />}
            </Sheet>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}

const renderOrdersGroup = () => (
  <SidebarGroup>
    <SidebarGroupLabel>Orders</SidebarGroupLabel>
    <SidebarGroupAction>
      <Plus /> <span className="sr-only">Add Order</span>
    </SidebarGroupAction>
    <SidebarGroupContent>
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton asChild>
            <Link href="/orders">
              <ShoppingBasket />
              See All Orders
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
        <SidebarMenuItem>
          <SidebarMenuButton asChild>
            <Link href="/payment-sync">
              <CircleAlert />
              Payment Issues
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
      <SidebarMenu>
        <SidebarMenuItem>
          <Sheet>
            <SheetTrigger asChild>
              <SidebarMenuButton>
                <Plus />
                Add Order
              </SidebarMenuButton>
            </SheetTrigger>
            <AddOrder />
          </Sheet>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarGroupContent>
  </SidebarGroup>
)

const renderFooter = () => (
  <SidebarFooter>
    <SidebarMenu>
      <SidebarMenuItem>
        <AdminAccountMenu sidebar />
      </SidebarMenuItem>
    </SidebarMenu>
  </SidebarFooter>
)

const AppSideBar = () => {
  return (
    <Sidebar collapsible="icon">
      {renderHeader()}
      <SidebarSeparator />
      <SidebarContent>
        {renderApplicationGroup()}
        <ProductsGroup />
        {renderOrdersGroup()}
      </SidebarContent>
      {renderFooter()}
    </Sidebar>
  )
}

export default AppSideBar
