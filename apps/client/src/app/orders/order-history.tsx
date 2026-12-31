import type { OrderListItem } from '@repo/types'
import { ArrowLeft, ArrowRight, CheckCircle2, ShoppingBag } from 'lucide-react'
import Link from 'next/link'
import React from 'react'

const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' })

const paymentLabels = {
  CREATING: 'Starting payment',
  OPEN: 'Awaiting payment',
  PROCESSING: 'Payment processing',
  SUCCEEDED: 'Paid',
  FAILED: 'Payment failed',
  CANCELED: 'Payment canceled',
  EXPIRED: 'Payment expired',
} satisfies Record<OrderListItem['paymentStatus'], string>

function OrderStatus({ order }: { order: OrderListItem }) {
  const { paymentStatus, refundStatus, disputeStatus } = order
  const paid = paymentStatus === 'SUCCEEDED'
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs font-medium sm:justify-end">
      <span
        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 ${paid ? 'bg-emerald-50 text-emerald-800' : 'bg-gray-100 text-gray-700'}`}
      >
        {paid && <CheckCircle2 aria-hidden="true" className="size-3.5" />}
        {paymentLabels[paymentStatus]}
      </span>
      {refundStatus !== 'NONE' && (
        <span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-900">
          {refundStatus === 'FULL' ? 'Fully refunded' : 'Partially refunded'}
        </span>
      )}
      {disputeStatus !== 'NONE' && (
        <span className="rounded-full bg-violet-50 px-2.5 py-1 text-violet-800">
          {disputeStatus === 'OPEN'
            ? 'Payment review open'
            : 'Payment review resolved'}
        </span>
      )}
    </div>
  )
}

function OrderReceipt({ order }: { order: OrderListItem }) {
  const {
    orderId,
    createdAt,
    currency,
    products,
    amountTotal,
    amountRefunded,
  } = order
  const formatter = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
  })
  const money = (cents: number) => formatter.format(cents / 100)

  return (
    <article className="rounded-xl border border-gray-200 bg-white text-gray-900">
      <header className="flex flex-col gap-3 border-b border-gray-200 p-4 sm:flex-row sm:items-start sm:justify-between sm:px-6">
        <div className="min-w-0">
          <h2 className="font-semibold">
            <time dateTime={createdAt}>{date.format(new Date(createdAt))}</time>
          </h2>
          <p className="mt-1 text-sm text-gray-600 wrap-anywhere">
            Order #{orderId}
          </p>
        </div>
        <OrderStatus order={order} />
      </header>
      <ul className="divide-y divide-gray-100 px-4 sm:px-6">
        {products.map((item, index) => (
          <li
            key={index}
            className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 py-5 sm:grid-cols-[1fr_auto_7rem] sm:items-center"
          >
            <div className="min-w-0 wrap-anywhere">
              <h3 className="font-medium">{item.name}</h3>
              <div className="mt-1 flex flex-wrap gap-x-4 text-sm text-gray-600">
                <span>
                  Size{' '}
                  <strong className="font-medium text-gray-900">
                    {item.selectedSize.toUpperCase()}
                  </strong>
                </span>
                <span>
                  Color{' '}
                  <strong className="font-medium text-gray-900">
                    {item.selectedColor.charAt(0).toUpperCase() +
                      item.selectedColor.slice(1)}
                  </strong>
                </span>
              </div>
            </div>
            <span className="col-start-1 text-sm text-gray-600 tabular-nums sm:col-start-2">
              {item.quantity} × {money(item.unitAmount)}
            </span>
            <span className="col-start-2 row-start-1 text-right font-medium tabular-nums sm:col-start-3">
              {money(item.unitAmount * item.quantity)}
            </span>
          </li>
        ))}
      </ul>
      <dl className="space-y-2 rounded-b-xl border-t border-gray-100 bg-gray-50 px-4 py-4 text-sm tabular-nums sm:px-6">
        <div className="flex items-center justify-between gap-2">
          <dt className="font-medium">
            {amountRefunded > 0 ? 'Original total' : 'Order total'}
          </dt>
          <dd className="text-lg font-semibold">{money(amountTotal)}</dd>
        </div>
        {amountRefunded > 0 && (
          <div className="flex items-center justify-between gap-2 text-gray-700">
            <dt>Refunded</dt>
            <dd className="font-medium">{money(amountRefunded)}</dd>
          </div>
        )}
      </dl>
    </article>
  )
}

export function OrderHistory({ orders }: { orders: OrderListItem[] }) {
  return (
    <main className="mx-auto max-w-4xl py-8">
      <Link
        href="/account"
        className="inline-flex items-center gap-2 text-sm text-gray-600 underline-offset-4 hover:underline"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        My account
      </Link>
      {orders.length === 0 ? (
        <div className="flex flex-col items-center py-16 text-center">
          <ShoppingBag aria-hidden="true" className="size-10 text-gray-500" />
          <h1 className="mt-5 text-2xl font-semibold">No orders yet</h1>
          <p className="mt-2 text-sm text-gray-600">
            Your orders will appear here once payment is confirmed.
          </p>
          <Link
            href="/products"
            className="mt-6 flex min-h-11 items-center gap-2 rounded-lg bg-gray-900 px-5 text-sm font-medium text-white hover:bg-gray-700"
          >
            Browse products <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
      ) : (
        <>
          <h1 className="my-6 text-3xl font-semibold tracking-tight">
            My orders <span className="text-gray-500">({orders.length})</span>
          </h1>
          <div className="space-y-6">
            {orders.map((order) => (
              <OrderReceipt key={order._id} order={order} />
            ))}
          </div>
        </>
      )}
    </main>
  )
}
