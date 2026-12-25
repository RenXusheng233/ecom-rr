import assert from 'node:assert/strict'
import test from 'node:test'
import { buyNowPath, directPurchase } from './buy-now'
import { storefrontReturnPath } from './auth-api'
import { toCheckoutRequest } from '../types'

const selection = { buy: '42', size: '41', color: 'blue', quantity: '2' }
const product = {
  id: 42,
  name: 'Boots',
  price: 49,
  colors: ['gray', 'blue'],
  sizes: ['40', '41'],
  images: { blue: '/products/3b.png' },
  description: '',
  shortDescription: '',
  categorySlug: 'shoes',
  createdAt: '',
  updatedAt: '',
}

test('direct checkout keeps the selected variant through sign-in and uses only catalog prices', async () => {
  const load = async () => product
  const item = await directPurchase({ ...selection, price: '1' }, load)
  assert.ok(item)
  assert.equal(item.price, 49)
  assert.equal(
    storefrontReturnPath(buyNowPath(item)),
    '/cart?buy=42&size=41&color=blue&quantity=2',
  )
  assert.deepEqual(toCheckoutRequest([item]), {
    cart: [
      {
        productId: '42',
        selectedSize: '41',
        selectedColor: 'blue',
        quantity: 2,
      },
    ],
  })
})

test('missing, invalid and unavailable items cannot start a direct purchase', async () => {
  for (const invalid of [
    { buy: '../orders' },
    { buy: ['1', '2'] },
    { size: '50' },
    { color: 'red' },
    { quantity: '0' },
    { quantity: '1.1' },
    { quantity: '9007199254740992' },
    { size: undefined },
    { color: ['gray', 'blue'] },
  ]) {
    assert.equal(
      await directPurchase({ ...selection, ...invalid }, async () => product),
      null,
    )
  }
  assert.equal(await directPurchase(selection, async () => null), null)
})
