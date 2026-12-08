import assert from 'node:assert/strict'
import { once } from 'node:events'
import { after, test } from 'node:test'
import express from 'express'
import type { Prisma, PrismaClient, Product } from '@repo/product-db'

const unexpectedQuery = async (): Promise<never> => {
  throw new Error('Unexpected catalog database query')
}

const database = {
  product: { findMany: unexpectedQuery, findUnique: unexpectedQuery },
  category: { findMany: unexpectedQuery },
}
;(globalThis as unknown as { prisma: PrismaClient }).prisma =
  database as unknown as PrismaClient

// Exercise the storefront contract independently of legacy Stripe sync.
process.env.CATALOG_SYNC_ENFORCEMENT = 'false'

const { default: productRouter } = await import('./product.route')
const { default: categoryRouter } = await import('./category.route')

const app = express()
app.use('/products', productRouter)
app.use('/categories', categoryRouter)

const server = app.listen(0, '127.0.0.1')
await once(server, 'listening')
after(
  () =>
    new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
    }),
)

const address = server.address()
assert(address && typeof address === 'object')
const get = (path: string) => fetch(`http://127.0.0.1:${address.port}${path}`)

const category = { id: 7, name: 'Shirts', slug: 'shirts' }
const productPayload = {
  id: 42,
  name: 'Cotton shirt',
  shortDescription: 'A blue shirt',
  description: 'A cotton shirt in blue',
  price: 25,
  colors: ['blue'],
  sizes: ['m'],
  images: { blue: '/products/shirt-blue.png' },
  categorySlug: 'shirts',
  createdAt: '2026-01-02T00:00:00.000Z',
  updatedAt: '2026-01-03T00:00:00.000Z',
}
const productRecord: Product = {
  ...productPayload,
  catalogVersion: 1,
  stripeSyncStatus: 'PENDING',
  stripeSyncedVersion: null,
  stripeSyncedAt: null,
  stripeSyncError: null,
  stripeSyncResultRevision: 0,
  createdAt: new Date(productPayload.createdAt),
  updatedAt: new Date(productPayload.updatedAt),
}

const assertProductPayload = (payload: unknown) => {
  assert(payload && typeof payload === 'object')
  const product = payload as Record<string, unknown>
  const fields = Object.keys(productPayload).map((key) => [key, product[key]])
  assert.deepEqual(Object.fromEntries(fields), productPayload)
}

test('GET /products applies the requested category, search, price sort, and limit', async (t) => {
  t.mock.method(
    database.product,
    'findMany',
    async (query: Prisma.ProductFindManyArgs) => {
      assert.deepEqual(query.where?.category, { slug: 'shirts' })
      assert.deepEqual(query.where?.name, {
        contains: 'SHIRT',
        mode: 'insensitive',
      })
      assert.deepEqual(query.orderBy, { price: 'asc' })
      assert.equal(query.take, 1)
      return [productRecord]
    },
  )

  const response = await get(
    '/products?category=shirts&search=SHIRT&sort=asc&limit=1',
  )

  assert.equal(response.status, 200)
  const products = await response.json()
  assert(Array.isArray(products))
  assert.equal(products.length, 1)
  assertProductPayload(products[0])
})

for (const [query, orderBy] of [
  ['', { createdAt: 'desc' }],
  ['?sort=desc', { price: 'desc' }],
  ['?sort=oldest', { createdAt: 'asc' }],
] as const) {
  test(`GET /products${query} keeps its sort order without imposing a limit`, async (t) => {
    t.mock.method(
      database.product,
      'findMany',
      async (args: Prisma.ProductFindManyArgs) => {
        assert.deepEqual(args.orderBy, orderBy)
        assert.equal(args.take, undefined)
        return []
      },
    )

    const response = await get(`/products${query}`)

    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), [])
  })
}

test('GET /products rejects an invalid limit before querying the database', async () => {
  for (const limit of ['0', '1.5', 'invalid']) {
    const response = await get(`/products?limit=${limit}`)

    assert.equal(response.status, 400)
    assert.deepEqual(await response.json(), { error: 'Invalid limit' })
  }
})

test('GET /products/:id returns a product by numeric ID', async (t) => {
  t.mock.method(
    database.product,
    'findUnique',
    async ({ where }: Prisma.ProductFindUniqueArgs) => {
      assert.equal(where.id, 42)
      return productRecord
    },
  )

  const response = await get('/products/42')

  assert.equal(response.status, 200)
  assertProductPayload(await response.json())
})

test('GET /products/:id rejects a malformed ID before querying the database', async () => {
  const response = await get('/products/invalid')

  assert.equal(response.status, 400)
  assert.deepEqual(await response.json(), { error: 'Invalid product ID' })
})

test('GET /products/:id returns 404 for a missing product', async (t) => {
  t.mock.method(database.product, 'findUnique', async () => null)

  const response = await get('/products/999')

  assert.equal(response.status, 404)
  assert.deepEqual(await response.json(), { error: 'Product not found' })
})

test('GET /categories returns the category array used by the storefront', async (t) => {
  t.mock.method(database.category, 'findMany', async () => [category])

  const response = await get('/categories')

  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), [category])
})
