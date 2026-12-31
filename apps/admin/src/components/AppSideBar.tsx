'use client'

import Link from 'next/link'
import Image from 'next/image'
import { usePathname } from 'next/navigation'
import {
  CircleAlert,
  Home,
  ListTree,
  Shirt,
  ShoppingBasket,
  Users,
} from 'lucide-react'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
  useSidebar,
} from './ui/sidebar'
import AdminAccountMenu from './AdminAccountMenu'
import CreateCatalogItem from './CreateCatalogItem'

const groups = [
  {
    title: 'Store',
    links: [
      { title: 'Overview', href: '/', icon: Home },
      { title: 'Users', href: '/users', icon: Users },
    ],
  },
  {
    title: 'Catalog',
    links: [
      { title: 'Products', href: '/products', icon: Shirt },
      { title: 'Categories', href: '/categories', icon: ListTree },
    ],
    actions: ['product', 'category'],
  },
  {
    title: 'Sales',
    links: [
      { title: 'Orders', href: '/orders', icon: ShoppingBasket },
      { title: 'Payment issues', href: '/payment-sync', icon: CircleAlert },
    ],
  },
] as const

export default function AppSideBar() {
  const pathname = usePathname()
  const { setOpenMobile } = useSidebar()
  const closeMobile = () => setOpenMobile(false)

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="py-4">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip="Store overview">
              <Link href="/" onClick={closeMobile}>
                <Image
                  src="/logo.svg"
                  alt=""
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
      <SidebarSeparator />
      <SidebarContent>
        {groups.map((group) => (
          <SidebarGroup key={group.title}>
            <SidebarGroupLabel>{group.title}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.links.map(({ href, title, icon: Icon }) => {
                  const active =
                    pathname === href || pathname.startsWith(href + '/')
                  return (
                    <SidebarMenuItem key={href}>
                      <SidebarMenuButton
                        asChild
                        isActive={active}
                        tooltip={title}
                      >
                        <Link
                          href={href}
                          aria-current={active ? 'page' : undefined}
                          onClick={closeMobile}
                        >
                          <Icon /> <span>{title}</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  )
                })}
                {'actions' in group &&
                  group.actions.map((item) => (
                    <SidebarMenuItem key={item}>
                      <CreateCatalogItem item={item} sidebar />
                    </SidebarMenuItem>
                  ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <AdminAccountMenu sidebar />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}
