import assert from 'node:assert/strict'
import { afterEach, mock, test } from 'node:test'
import { fetchProduct, fetchProducts } from './product'

afterEach(() => mock.restoreAll())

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
