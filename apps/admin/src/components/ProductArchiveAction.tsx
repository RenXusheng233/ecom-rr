'use client'

import { useTransition } from 'react'
import { useAuth } from '@clerk/nextjs'
import { useMutation } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { toast } from 'react-toastify'
import { adminCatalogApiUrl } from '@/lib/admin-catalog-api'
import { Button } from './ui/button'

export default function ProductArchiveAction({
  id,
  name,
  archived,
}: {
  id: number
  name: string
  archived: boolean
}) {
  const { getToken } = useAuth()
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  const action = archived ? 'Restore' : 'Archive'
  const failureMessage = `Failed to ${action.toLowerCase()} product`

  const mutation = useMutation({
    mutationFn: async (nextArchived: boolean) => {
      const token = await getToken()
      if (!token) throw new Error('Please sign in again')
      const response = await fetch(
        `${adminCatalogApiUrl}/products/${id}/archive`,
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ archived: nextArchived }),
        },
      )
      if (!response.ok) {
        const result = await response.json().catch(() => null)
        throw new Error(result?.error ?? failureMessage)
      }
    },
    onSuccess: (_, nextArchived) => {
      toast.success(nextArchived ? 'Product archived' : 'Product restored')
      startRefresh(() => router.refresh())
    },
    onError: (error) => toast.error(error.message),
  })

  return (
    <Button
      variant="outline"
      size="sm"
      aria-label={`${action} ${name}`}
      disabled={mutation.isPending || refreshing}
      onClick={() => mutation.mutate(!archived)}
    >
      {action}
    </Button>
  )
}
