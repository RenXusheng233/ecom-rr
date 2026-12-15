import Link from 'next/link'
import { UserRound } from 'lucide-react'

export default function ProfileButton() {
  return (
    <Link
      href="/account"
      aria-label="My account"
      className="flex items-center gap-2 text-sm"
    >
      <UserRound className="size-5" />
      <span className="hidden md:inline">My account</span>
    </Link>
  )
}
