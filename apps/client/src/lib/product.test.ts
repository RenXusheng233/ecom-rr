import assert from 'node:assert/strict'
import { afterEach, mock, test } from 'node:test'
import { fetchProduct, fetchProducts } from './product'

afterEach(() => mock.restoreAll())

test('catalog and detail reads stay fresh across price changes and archiving', async () => {
  const product = {
    id: 1,
    name: 'Sneakers',
    shortDescription: '',
    description: '',
    price: 112,
    sizes: ['41'],
    colors: ['gray'],
    images: { gray: '/gray.png' },
    categorySlug: 'shoes',
    createdAt: '',
    updatedAt: '',
  }
  let archived = false
  mock.method(
    globalThis,
    'fetch',
    async (url: string, options: RequestInit) => {
      assert.equal(options.cache, 'no-store')
      if (url.endsWith('/products/1'))
        return archived
          ? new Response(null, { status: 404 })
          : Response.json(product)
      return Response.json(archived ? [] : [product])
    },
  )

  for (const price of [112, 119]) {
    product.price = price
    assert.equal((await fetchProducts())[0]?.price, price)
    assert.equal((await fetchProduct('1'))?.price, price)
  }
  archived = true
  assert.deepEqual(await fetchProducts(), [])
  assert.equal(await fetchProduct('1'), null)
})

test('sends search as a single literal value and keeps the home limit separate', async () => {
  const search = 'tee&hat + 夏#1?sort=desc&limit=90'
  mock.method(globalThis, 'fetch', async (url: string) => {
    const params = new URL(url).searchParams
    assert.equal(params.get('search'), search)
    assert.deepEqual(params.getAll('limit'), ['8'])
    assert.deepEqual(params.getAll('sort'), ['asc'])
    assert.equal(params.has('category'), false)
    return Response.json([])
  })
  assert.deepEqual(
    await fetchProducts({ search, sort: 'asc', category: 'All' }, 8),
    [],
  )
})

test('HTTP errors and malformed catalog responses are not empty results', async () => {
  for (const response of [
    Response.json([], { status: 503 }),
    Response.json({}),
    Response.json([{ id: 1 }]),
  ]) {
    mock.method(globalThis, 'fetch', async () => response)
    await assert.rejects(fetchProducts())
    mock.restoreAll()
  }
})

test('missing products are distinct from malformed product details', async () => {
  mock.method(
    globalThis,
    'fetch',
    async () => new Response(null, { status: 404 }),
  )
  assert.equal(await fetchProduct('42'), null)
  mock.restoreAll()
  mock.method(globalThis, 'fetch', async () => Response.json({ id: 42 }))
  await assert.rejects(fetchProduct('42'))
})
