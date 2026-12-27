import Image from 'next/image'
import Link from 'next/link'

export default function BrandLink() {
  return (
    <Link
      href="/"
      aria-label="TrendRR home"
      className="inline-flex items-center gap-2"
    >
      <Image
        src="/rr-mark.svg"
        alt=""
        width={36}
        height={36}
        className="size-8 md:size-9"
      />
      <span className="hidden text-xl font-bold tracking-tight md:block">
        TrendRR
      </span>
    </Link>
  )
}
