'use client'

import { useAuth } from '@/hooks/useAuth'
import { notFound } from 'next/navigation'

export default function TestPage() {
  const { status } = useAuth()
  if (status === 'loading') return null
  if (status !== 'authenticated') notFound()

  return <p>Store API session verified.</p>
}
