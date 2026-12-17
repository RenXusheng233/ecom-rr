import Link from 'next/link'
import type { AdminAccount } from '@repo/types/admin-account'
import { Badge } from '@/components/ui/badge'
import { TableCell, TableRow } from '@/components/ui/table'

const date = new Intl.DateTimeFormat('en', {
  dateStyle: 'medium',
  timeZone: 'UTC',
})

export function AccountDate({ value }: { value: string }) {
  return (
    <time dateTime={value} title={value}>
      {date.format(new Date(value))}
    </time>
  )
}

export function AccountStatus({ account }: { account: AdminAccount }) {
  return account.disabledAt ? (
    <Badge variant="destructive">Disabled</Badge>
  ) : (
    <Badge variant="outline">Active</Badge>
  )
}

export function accountRole(account: AdminAccount) {
  return account.role === 'ADMIN' ? 'Administrator' : 'Customer'
}

export function AccountRow({
  account,
  query,
}: {
  account: AdminAccount
  query: string
}) {
  return (
    <TableRow>
      <TableCell>
        <Link
          href={`/users/${encodeURIComponent(account.id)}?${query}`}
          className="font-medium underline underline-offset-4"
        >
          {account.username}
        </Link>
      </TableCell>
      <TableCell>{accountRole(account)}</TableCell>
      <TableCell>
        <AccountStatus account={account} />
      </TableCell>
      <TableCell>
        <AccountDate value={account.createdAt} />
      </TableCell>
    </TableRow>
  )
}
