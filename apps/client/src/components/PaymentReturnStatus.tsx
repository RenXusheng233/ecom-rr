'use client'

import { useAuth } from '@clerk/nextjs'
import { ArrowRight, CheckCircle2, Clock3, XCircle } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import useCartStore from '@/stores/cartStore'
import { checkoutApiUrl, usesStoreApiCheckout } from '@/lib/catalog-api'
import {
  checkoutFingerprintKey,
  checkoutKey,
  consumeCheckoutConfirmation,
} from '@/lib/checkoutSession'
import { toCheckoutRequest } from '@/types'

type CheckoutStatus = {
  paymentAttemptId: string
  orderId: string | null
  paymentStatus:
    | 'CREATING'
    | 'OPEN'
    | 'PROCESSING'
    | 'SUCCEEDED'
    | 'FAILED'
    | 'CANCELED'
    | 'EXPIRED'
  refundStatus: 'NONE' | 'PARTIAL' | 'FULL'
  disputeStatus: 'NONE' | 'OPEN' | 'WON' | 'LOST'
  orderStatus: 'NOT_CREATED' | 'PENDING' | 'CONFIRMED'
  amountTotal: number
  currency: 'usd'
}

const terminalFailures = new Set(['FAILED', 'CANCELED', 'EXPIRED'])
const previewPollWindowMs = 30_000

const clearCheckoutIdempotency = () => {
  sessionStorage.removeItem(checkoutKey)
  sessionStorage.removeItem(checkoutFingerprintKey)
}

export default function PaymentReturnStatus({
  sessionId,
}: {
  sessionId: string
}) {
  const { isLoaded, isSignedIn, sessionId: authSessionId } = useAuth()
  if (!isLoaded) return <p role="status">Loading payment status…</p>
  if (!isSignedIn || !authSessionId) {
    const returnPath = `/return?session_id=${encodeURIComponent(sessionId)}`
    return (
      <Link href={`/sign-in?redirect_url=${encodeURIComponent(returnPath)}`}>
        Sign in to check your payment
      </Link>
    )
  }
  return (
    <SessionPaymentStatus
      key={authSessionId}
      authSessionId={authSessionId}
      sessionId={sessionId}
    />
  )
}

function SessionPaymentStatus({
  authSessionId,
  sessionId,
}: {
  authSessionId: string
  sessionId: string
}) {
  const { getToken } = useAuth()
  const clearCart = useCartStore((state) => state.clearCart)
  const [status, setStatus] = useState<CheckoutStatus | null>(null)
  const [error, setError] = useState(false)
  const [pollingPaused, setPollingPaused] = useState(false)
  const [pollRun, setPollRun] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let refreshToken = usesStoreApiCheckout
    let timer: ReturnType<typeof setTimeout> | undefined
    const stopPolling = () => {
      controller.abort()
      clearTimeout(timer)
      clearTimeout(deadline)
    }
    const deadline = usesStoreApiCheckout
      ? setTimeout(() => {
          stopPolling()
          setPollingPaused(true)
        }, previewPollWindowMs)
      : undefined

    const poll = async () => {
      try {
        const token = await getToken(
          refreshToken ? { skipCache: true } : undefined,
        )
        if (controller.signal.aborted) return
        if (!token) throw new Error('Authentication required')
        refreshToken = false
        const response = await fetch(
          `${checkoutApiUrl}/sessions/${encodeURIComponent(sessionId)}`,
          {
            cache: 'no-store',
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          },
        )
        if (!response.ok) {
          refreshToken = usesStoreApiCheckout && response.status === 401
          throw new Error('Status lookup failed')
        }
        const next = (await response.json()) as CheckoutStatus
        if (controller.signal.aborted) return
        setStatus(next)
        setError(false)

        if (next.orderStatus === 'CONFIRMED') {
          stopPolling()
          if (usesStoreApiCheckout) {
            if (
              consumeCheckoutConfirmation(
                sessionStorage,
                sessionId,
                authSessionId,
                toCheckoutRequest(useCartStore.getState().cart),
              )
            )
              clearCart()
          } else {
            clearCart()
            clearCheckoutIdempotency()
          }
          return
        }
        if (terminalFailures.has(next.paymentStatus)) {
          stopPolling()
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
  }, [authSessionId, clearCart, getToken, pollRun, sessionId])

  const confirmed = status?.orderStatus === 'CONFIRMED'
  const failed = status ? terminalFailures.has(status.paymentStatus) : false
  const title = confirmed
    ? 'Order confirmed'
    : failed
      ? 'Payment not completed'
      : status?.paymentStatus === 'SUCCEEDED'
        ? 'Payment received, creating your order'
        : 'Payment is processing'
  const Icon = confirmed ? CheckCircle2 : failed ? XCircle : Clock3

  return (
    <div className="flex justify-center py-12">
      <div className="w-full max-w-lg rounded-lg border border-gray-100 bg-white p-8 text-center shadow-lg">
        <div
          className={`mx-auto flex h-16 w-16 items-center justify-center rounded-full ${
            confirmed
              ? 'bg-green-100 text-green-600'
              : failed
                ? 'bg-red-100 text-red-600'
                : 'bg-amber-100 text-amber-700'
          }`}
        >
          <Icon className="h-9 w-9" />
        </div>
        <h1 className="mt-5 text-2xl font-medium text-gray-800">{title}</h1>
        <p className="mt-2 text-sm text-gray-500">
          {confirmed
            ? 'Your payment and order are safely recorded.'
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
        {failed && (
          <Link
            href="/cart"
            onClick={
              usesStoreApiCheckout ? undefined : clearCheckoutIdempotency
            }
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-lg border border-gray-300 p-2.5 font-medium text-gray-800 transition-colors hover:bg-gray-50"
          >
            Return to cart
            <ArrowRight className="h-4 w-4" />
          </Link>
        )}
      </div>
    </div>
  )
}
