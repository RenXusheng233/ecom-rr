'use client'

import Link from 'next/link'
import { useParams, useSearchParams } from 'next/navigation'
import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import type { AdminAccount } from '@repo/types/admin-account'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { useAdminSession } from '@/components/providers/AdminSessionProvider'
import { useAdminRequest, useAdminQuery } from '@/hooks/use-admin-api'
import { AdminRequestError } from '@/lib/admin-catalog-api'
import { AccountDate, accountRole, AccountStatus } from '../columns'

function CustomerAccess({ account }: { account: AdminAccount }) {
  const [open, setOpen] = useState(false)
  const { session } = useAdminSession()
  const client = useQueryClient()
  const request = useAdminRequest()
  const disable = account.disabledAt === null
  const action = disable ? 'Disable' : 'Reactivate'
  const mutation = useMutation({
    mutationFn: async () => {
      const response = await request(
        `/admin/accounts/${encodeURIComponent(account.id)}/status`,
        {
          method: 'PUT',
          body: { disabled: disable },
        },
      )
      return (await response.json()) as AdminAccount
    },
    onSuccess: (updated) => {
      const key = ['admin', session.sessionId, 'accounts']
      client.setQueryData(
        [...key, `/admin/accounts/${encodeURIComponent(account.id)}`],
        updated,
      )
      void client.invalidateQueries({ queryKey: key })
      setOpen(false)
    },
  })
  const description = disable
    ? 'Disabling this account signs the customer out on all devices and blocks sign-in and password recovery. Their orders are preserved.'
    : 'Reactivating this account lets the customer sign in again. They must sign in on each device.'
  return (
    <section className="space-y-3 rounded-lg border p-5">
      <h2 className="font-semibold">Customer access</h2>
      <p className="text-sm text-muted-foreground">{description}</p>
      <Sheet
        open={open}
        onOpenChange={(value) => {
          if (mutation.isPending) return
          mutation.reset()
          setOpen(value)
        }}
      >
        <SheetTrigger asChild>
          <Button variant={disable ? 'destructive' : 'default'}>
            {action} account
          </Button>
        </SheetTrigger>
        <SheetContent>
          <SheetHeader>
            <SheetTitle className="break-words">
              {action} {account.username}?
            </SheetTitle>
            <SheetDescription>{description}</SheetDescription>
          </SheetHeader>
          {mutation.isError && (
            <p role="alert" className="px-4 text-sm text-destructive">
              {mutation.error.message}
            </p>
          )}
          <SheetFooter>
            <Button
              disabled={mutation.isPending}
              variant={disable ? 'destructive' : 'default'}
              onClick={() => mutation.mutate()}
            >
              {mutation.isPending
                ? 'Saving…'
                : 'Confirm ' + action.toLowerCase()}
            </Button>
            <Button
              disabled={mutation.isPending}
              variant="outline"
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </section>
  )
}

export default function UserPage() {
  const { id } = useParams<{ id: string }>()
  const params = useSearchParams()
  const query = useAdminQuery(`/admin/accounts/${encodeURIComponent(id)}`)
  const account = query.data
  const missing =
    query.error instanceof AdminRequestError && query.error.status === 404
  return (
    <div className="mx-auto max-w-2xl space-y-6 py-6">
      <Link
        href={'/users?' + params.toString()}
        className="inline-flex items-center gap-2 text-sm hover:underline"
      >
        <ArrowLeft size={16} />
        Back to users
      </Link>
      {query.isPending ? (
        <Skeleton role="status" aria-label="Loading user" className="h-56" />
      ) : query.isError || !account ? (
        <div role="alert" className="space-y-3">
          <p>
            {missing ? 'Account not found.' : 'Could not load account details.'}
          </p>
          {!missing && (
            <Button variant="outline" onClick={() => void query.refetch()}>
              Try again
            </Button>
          )}
        </div>
      ) : (
        <>
          <header className="flex flex-wrap items-center gap-3">
            <h1 className="break-all text-2xl font-semibold tracking-tight">
              {account.username}
            </h1>
            <AccountStatus account={account} />
          </header>
          <dl className="grid gap-2 rounded-lg border p-5 text-sm sm:grid-cols-[9rem_1fr] sm:gap-4">
            <dt className="text-muted-foreground">Account ID</dt>
            <dd className="break-all font-mono">{account.id}</dd>
            <dt className="text-muted-foreground">Role</dt>
            <dd>{accountRole(account)}</dd>
            <dt className="text-muted-foreground">Registered (UTC)</dt>
            <dd>
              <AccountDate value={account.createdAt} />
            </dd>
            {account.disabledAt && (
              <>
                <dt className="text-muted-foreground">Disabled (UTC)</dt>
                <dd>
                  <AccountDate value={account.disabledAt} />
                </dd>
              </>
            )}
          </dl>
          {account.role === 'CUSTOMER' ? (
            <CustomerAccess
              key={account.id + (account.disabledAt ?? 'active')}
              account={account}
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              Administrator accounts are read-only here.
            </p>
          )}
        </>
      )}
    </div>
  )
}
