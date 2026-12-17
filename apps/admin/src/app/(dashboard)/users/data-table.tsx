import Link from 'next/link'
import type { AdminAccountPage } from '@repo/types/admin-account'
import { Button } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { AccountRow } from './columns'

export function DataTable({
  data,
  page,
  search,
}: {
  data: AdminAccountPage
  page: number
  search: string
}) {
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize))
  const query = (target: number) =>
    new URLSearchParams({ search, page: String(target) }).toString()
  return (
    <div className="overflow-hidden rounded-md border">
      <Table aria-label="Users">
        <TableHeader>
          <TableRow>
            <TableHead>Username</TableHead>
            <TableHead>Role</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Registered (UTC)</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.items.map((account) => (
            <AccountRow
              key={account.id}
              account={account}
              query={query(page)}
            />
          ))}
          {!data.items.length && (
            <TableRow>
              <TableCell
                colSpan={4}
                className="h-24 text-center text-muted-foreground"
              >
                {page > pages ? 'This page has no users.' : 'No users found.'}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      <nav
        aria-label="User pages"
        className="flex flex-wrap items-center justify-between gap-3 border-t p-3 text-sm"
      >
        <span>
          {data.total} {data.total === 1 ? 'user' : 'users'}
        </span>
        <div className="flex items-center gap-3">
          {page > 1 ? (
            <Button variant="outline" size="sm" asChild>
              <Link href={'/users?' + query(Math.min(page - 1, pages))}>
                Previous
              </Link>
            </Button>
          ) : (
            <Button variant="outline" size="sm" disabled>
              Previous
            </Button>
          )}
          {page <= pages && (
            <span>
              Page {page} of {pages}
            </span>
          )}
          {page < pages ? (
            <Button variant="outline" size="sm" asChild>
              <Link href={'/users?' + query(page + 1)}>Next</Link>
            </Button>
          ) : (
            <Button variant="outline" size="sm" disabled>
              Next
            </Button>
          )}
        </div>
      </nav>
    </div>
  )
}
