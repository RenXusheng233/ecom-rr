'use client'

import { useAuth } from '@/hooks/useAuth'
import { commerceOptions } from '@/lib/commerce'
import { ArrowRight, CheckCircle2, Clock3 } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import useCartStore from '@/stores/cartStore'
import { storeApiUrl } from '@/lib/catalog-api'
import { consumeCheckoutConfirmation } from '@/lib/checkoutSession'
import { toCheckoutRequest } from '@/types'

type CheckoutStatus = {
  paymentStatus: 'PROCESSING' | 'SUCCEEDED'
  orderStatus: 'PENDING' | 'CONFIRMED'
}

const pollWindowMs = 30_000

export default function PaymentReturnStatus({
  sessionId,
}: {
  sessionId: string
}) {
  const { session, refresh } = useAuth()
  const authSessionId = session?.sessionId
  const [missing, setMissing] = useState(false)
  const clearCart = useCartStore((state) => state.clearCart)
  const [status, setStatus] = useState<CheckoutStatus | null>(null)
  const [error, setError] = useState(false)
  const [pollingPaused, setPollingPaused] = useState(false)
  const [pollRun, setPollRun] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    if (!authSessionId) return
    const options = commerceOptions(authSessionId)
    let timer: ReturnType<typeof setTimeout> | undefined
    const stopPolling = () => {
      controller.abort()
      clearTimeout(timer)
      clearTimeout(deadline)
    }
    const deadline = setTimeout(() => {
      stopPolling()
      setPollingPaused(true)
    }, pollWindowMs)

    const poll = async () => {
      try {
        const response = await fetch(
          `${storeApiUrl}/sessions/${encodeURIComponent(sessionId)}`,
          {
            ...options,
            signal: controller.signal,
          },
        )
        if (controller.signal.aborted) return
        if (response.status === 401 || response.status === 404) {
          stopPolling()
          if (response.status === 401) void refresh()
          setMissing(true)
          return
        }
        if (!response.ok) throw new Error('Status lookup failed')
        const next = (await response.json()) as CheckoutStatus
        if (controller.signal.aborted) return
        setStatus(next)
        setError(false)

        if (next.orderStatus === 'CONFIRMED') {
          stopPolling()
          if (
            consumeCheckoutConfirmation(
              sessionStorage,
              sessionId,
              authSessionId,
              toCheckoutRequest(useCartStore.getState().cart),
            )
          ) {
            clearCart()
          }
          return
        }
      } catch {
        if (controller.signal.aborted) return
        setError(true)
      }
      timer = setTimeout(() => void poll(), 2000)
    }

    void poll()
    return stopPolling
  }, [authSessionId, clearCart, refresh, pollRun, sessionId])

  if (missing)
    return (
      <p role="alert" className="py-12 text-center">
        Payment status is unavailable for this account.{' '}
        <Link className="underline" href="/orders">
          View my orders
        </Link>
      </p>
    )
  const confirmed = status?.orderStatus === 'CONFIRMED'
  const title = confirmed ? 'Demo order confirmed' : 'Processing test payment'
  const Icon = confirmed ? CheckCircle2 : Clock3

  return (
    <div className="flex justify-center py-12">
      <div className="w-full max-w-lg rounded-lg border border-gray-100 bg-white p-8 text-center shadow-lg">
        <div
          className={`mx-auto flex h-16 w-16 items-center justify-center rounded-full ${
            confirmed
              ? 'bg-green-100 text-green-600'
              : 'bg-amber-100 text-amber-700'
          }`}
        >
          <Icon className="h-9 w-9" />
        </div>
        <h1 className="mt-5 text-2xl font-medium text-gray-800">{title}</h1>
        <p className="mt-2 text-sm text-gray-500">
          {confirmed
            ? 'Your demo order is saved. You haven’t been charged and nothing will be shipped.'
            : pollingPaused
              ? 'Your order hasn’t been confirmed yet. Check again for an update.'
              : error
                ? 'We could not refresh the status. Retrying automatically…'
                : 'You can keep this page open while we confirm the result.'}
        </p>

        {pollingPaused && (
          <button
            type="button"
            className="mt-6 rounded-lg border border-gray-300 px-4 py-2 font-medium"
            onClick={() => {
              setPollingPaused(false)
              setPollRun((run) => run + 1)
            }}
          >
            Check status again
          </button>
        )}

        {status && (
          <div className="mt-8 grid gap-3 rounded-lg bg-gray-50 p-4 text-left text-sm">
            <div className="flex justify-between gap-4">
              <span className="text-gray-500">Payment</span>
              <span className="font-medium text-gray-800">
                {status.paymentStatus}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-gray-500">Order</span>
              <span className="font-medium text-gray-800">
                {status.orderStatus}
              </span>
            </div>
          </div>
        )}

        {confirmed && (
          <Link
            href="/orders"
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-lg bg-gray-800 p-2.5 font-medium text-white shadow-lg transition-colors hover:bg-gray-900"
          >
            See your order
            <ArrowRight className="h-4 w-4" />
          </Link>
        )}
      </div>
    </div>
  )
}
