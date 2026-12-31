import { useAvatar } from '@/hooks/useAvatar'
import Image from 'next/image'
import Link from 'next/link'

export default function ProfileButton({ accountId }: { accountId: string }) {
  const { avatar } = useAvatar(accountId)
  return (
    <Link
      href="/account"
      aria-label="My account"
      title="My account"
      className="grid size-11 place-items-center rounded-full outline-offset-2 hover:ring-1 hover:ring-gray-300"
    >
      <Image
        src={`/avatars/${avatar}.svg`}
        alt=""
        width={36}
        height={36}
        className="rounded-full"
      />
    </Link>
  )
}
