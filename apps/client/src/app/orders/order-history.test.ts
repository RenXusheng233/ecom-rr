import assert from 'node:assert/strict'
import test from 'node:test'
import type { OrderListItem } from '@repo/types'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { OrderHistory } from './order-history'

const item = {
  productId: '7',
  name: 'Relaxed Tee',
  selectedSize: 'm',
  selectedColor: 'gray',
  quantity: 2,
  unitAmount: 2599,
}

const order: OrderListItem = {
  _id: 'order-1',
  orderId: 'order-1',
  userId: 'customer-1',
  email: null,
  paymentStatus: 'SUCCEEDED',
  refundStatus: 'NONE',
  disputeStatus: 'NONE',
  amountRefunded: 0,
  amountTotal: 7797,
  currency: 'usd',
  createdAt: '2026-04-04T12:00:00Z',
  updatedAt: '2026-04-04T12:00:00Z',
  products: [
    item,
    { ...item, selectedSize: 'xl', selectedColor: 'white', quantity: 1 },
  ],
}

function render(orders: OrderListItem[]) {
  return renderToStaticMarkup(createElement(OrderHistory, { orders }))
}

function receipt(changes: Partial<OrderListItem> = {}) {
  return render([{ ...order, ...changes }])
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
}

test('keeps purchases of different variants separate with their saved prices', () => {
  const text = receipt()
  assert.match(text, /Relaxed Tee Size M Color Gray 2 × \$25\.99 \$51\.98/)
  assert.match(text, /Relaxed Tee Size XL Color White 1 × \$25\.99 \$25\.99/)
  assert.match(text, /Order total \$77\.97/)
  assert.doesNotMatch(text, /refund|payment review/i)
})

test('shows the original payment, a partial refund and an open review independently', () => {
  const text = receipt({
    refundStatus: 'PARTIAL',
    amountRefunded: 999,
    disputeStatus: 'OPEN',
  })
  assert.match(text, /Paid/)
  assert.match(text, /Partially refunded/)
  assert.match(text, /Payment review open/)
  assert.match(text, /Original total \$77\.97 Refunded \$9\.99/)
})

test('a resolved review is separate from a full refund', () => {
  const text = receipt({
    refundStatus: 'FULL',
    amountRefunded: 7797,
    disputeStatus: 'RESOLVED',
  })
  assert.match(text, /Fully refunded/)
  assert.match(text, /Payment review resolved/)
  assert.match(text, /Original total \$77\.97 Refunded \$77\.97/)
})

test('an empty history links to the product catalog', () => {
  const html = render([])
  assert.match(html, /No orders yet/)
  assert.match(html, /href="\/products"/)
})
