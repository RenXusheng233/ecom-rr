'use client'

import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useAdminQuery } from '@/hooks/use-admin-api'
import { DataTable } from './data-table'

export default function UsersPage() {
  const params = useSearchParams()
  const router = useRouter()
  const search = params.get('search') ?? ''
  const pageParam = params.get('page') ?? ''
  const page = /^[1-9]\d{0,6}$/.test(pageParam) ? Number(pageParam) : 1
  const query = new URLSearchParams({ search, page: String(page) })
  const accounts = useAdminQuery(`/admin/accounts?${query}`)

  return (
    <div className="space-y-5 pb-8">
      <h1 className="rounded-md bg-secondary px-4 py-2 font-semibold">Users</h1>
      <form
        role="search"
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          const term = String(
            new FormData(event.currentTarget).get('search'),
          ).trim()
          router.push(
            term ? '/users?' + new URLSearchParams({ search: term }) : '/users',
          )
        }}
      >
        <Input
          key={search}
          name="search"
          type="search"
          aria-label="Search by username"
          placeholder="Search by username"
          defaultValue={search}
          maxLength={30}
          pattern="[a-zA-Z0-9_\-]*"
          title="Use letters, numbers, underscores or hyphens."
          className="min-w-40 max-w-sm flex-1"
        />
        <Button type="submit">
          <Search /> Search
        </Button>
        {(search || page !== 1) && (
          <Button variant="ghost" asChild>
            <Link href="/users">Clear</Link>
          </Button>
        )}
      </form>
      {accounts.isPending ? (
        <Skeleton role="status" aria-label="Loading users" className="h-64" />
      ) : accounts.isError ? (
        <div className="space-y-3 rounded-md border p-4" role="alert">
          <p>Unable to load users. Check the search and try again.</p>
          <Button variant="outline" onClick={() => void accounts.refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <DataTable data={accounts.data} page={page} search={search} />
      )}
    </div>
  )
}
