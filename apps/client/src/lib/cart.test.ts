import assert from 'node:assert/strict'
import test from 'node:test'
import { addCartItem, checkoutSubtotal, reviewCart } from './cart'

const saved = {
  id: 5,
  name: 'Old boots',
  price: 60,
  colors: ['blue', 'gray'],
  sizes: ['s', 'm'],
  images: { blue: '/blue.png', gray: '/gray.png' },
  description: '',
  shortDescription: '',
  categorySlug: 'shoes',
  createdAt: '',
  updatedAt: '',
  selectedSize: 's',
  selectedColor: 'blue',
  quantity: 2,
}
const current = {
  id: 5,
  name: 'Boots',
  price: 50,
  images: { blue: '/new.png' },
  sizes: ['s'],
  colors: ['blue'],
}

test('adding the same variant refreshes the item without mutating saved lines', () => {
  const other = { ...saved, selectedColor: 'gray' }
  const cart = addCartItem([Object.freeze(saved), other], {
    ...saved,
    ...current,
    quantity: 1,
  })
  assert.deepEqual(cart, [{ ...saved, ...current, quantity: 3 }, other])
  assert.equal(saved.quantity, 2)
  assert.equal(addCartItem([saved], { ...saved, selectedSize: 'm' }).length, 2)
})

test('cart review uses catalog prices, retains the previous unit price and leaves storage untouched', () => {
  const review = reviewCart([saved], [current])
  assert.equal(review.subtotal, 100)
  assert.equal(review.lines[0]?.previousPrice, 60)
  assert.deepEqual(review.lines[0]?.item, { ...saved, ...current })
  assert.equal(saved.price, 60)
  assert.equal(reviewCart([], []).subtotal, 0)
})

test('one unavailable product, variant, price or quantity blocks the whole cart and remains removable', () => {
  for (const item of [
    { ...saved, id: 2 },
    { ...saved, selectedSize: 'm' },
    { ...saved, selectedColor: 'gray' },
    { ...saved, quantity: 0 },
    { ...saved, quantity: 1.5 },
  ]) {
    const review = reviewCart([saved, item], [current])
    assert.equal(review.subtotal, 0)
    assert.ok(review.lines[1]?.issue)
    assert.equal(review.lines[1]?.item, item)
  }
  assert.equal(reviewCart([saved], [{ ...current, price: 0 }]).subtotal, 0)
})

test('a missing or unreadable saved price requires review at the current price', () => {
  const invalid = JSON.parse(JSON.stringify({ ...saved, price: '60' }))
  const review = reviewCart([invalid], [current])
  assert.equal(review.lines[0]?.previousPrice, null)
  assert.equal(review.subtotal, 100)
})

test('empty or invalid carts have no payable subtotal', () => {
  const line = { price: 49, quantity: 2 }
  assert.equal(checkoutSubtotal([]), 0)
  assert.equal(checkoutSubtotal([line, { price: 10, quantity: 1 }]), 108)
  for (const invalid of [
    { price: 0, quantity: 1 },
    { price: Number.NaN, quantity: 1 },
    { price: 49, quantity: 0 },
    { price: 49, quantity: -1 },
  ]) {
    assert.equal(checkoutSubtotal([line, invalid]), 0)
  }
})
