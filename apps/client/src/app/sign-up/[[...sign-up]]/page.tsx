import { redirect } from 'next/navigation'
import { accountPath } from '@/lib/auth-api'

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ redirect_url?: string | string[] }>
}) {
  const { redirect_url } = await searchParams
  redirect(
    accountPath(
      'sign-up',
      typeof redirect_url === 'string' ? redirect_url : null,
    ),
  )
}
