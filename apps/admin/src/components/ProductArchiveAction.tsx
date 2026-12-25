'use client'

import { useMutation } from '@tanstack/react-query'
import { toast } from 'react-toastify'
import { useCatalogWrite } from '@/hooks/use-admin-api'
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
  const write = useCatalogWrite()
  const action = archived ? 'Restore' : 'Archive'

  const mutation = useMutation({
    mutationFn: (archived: boolean) =>
      write(`/products/${id}/archive`, { method: 'PUT', body: { archived } }),
    onSuccess: (_, nextArchived) => {
      toast.success(nextArchived ? 'Product archived' : 'Product restored')
    },
    onError: (error) => toast.error(error.message),
  })

  return (
    <Button
      variant="outline"
      size="sm"
      aria-label={`${action} ${name}`}
      disabled={mutation.isPending}
      onClick={() => mutation.mutate(!archived)}
    >
      {action}
    </Button>
  )
}
