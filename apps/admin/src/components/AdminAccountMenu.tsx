'use client'

import Link from 'next/link'
import { ChevronUp, KeyRound, LogOut, User } from 'lucide-react'
import { useAdminSession } from './providers/AdminSessionProvider'
import { Avatar, AvatarFallback } from './ui/avatar'
import { SidebarMenuButton } from './ui/sidebar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'

export default function AdminAccountMenu({
  sidebar = false,
}: {
  sidebar?: boolean
}) {
  const { session, signOut, signingOut } = useAdminSession()
  const { username } = session.account
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {sidebar ? (
          <SidebarMenuButton aria-label="Sidebar account menu">
            <User />
            <span className="truncate">{username}</span>
            <ChevronUp className="ml-auto" />
          </SidebarMenuButton>
        ) : (
          <button
            type="button"
            className="rounded-full focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Account menu"
          >
            <Avatar>
              <AvatarFallback>
                {username.slice(0, 2).toUpperCase()}
              </AvatarFallback>
            </Avatar>
          </button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align={sidebar ? 'start' : 'end'} sideOffset={8}>
        <DropdownMenuLabel>{username}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/account">
            <KeyRound />
            Change password
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          disabled={signingOut}
          onSelect={() => void signOut()}
        >
          <LogOut />
          {signingOut ? 'Signing out…' : 'Sign out'}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
