import assert from 'node:assert/strict'
import test from 'node:test'
import {
  catalogPath,
  readFilters,
  productPath,
  resolveVariant,
} from './catalog-query'

test('omits all, empty search and default sort, but retains real categories', () => {
  for (const category of ['All', 'all'])
    assert.equal(
      catalogPath('/products', { category, sort: 'newest', search: '  ' }),
      '/products',
    )
  assert.equal(
    catalogPath('/products', { category: 'T-shirts' }),
    '/products?category=T-shirts',
  )
})
test('server and browser read the same first values and drop unrelated parameters', () => {
  const expected = { category: 'bags', search: 'a+b & c', sort: 'newest' }
  const filters = readFilters({
    category: ['bags', 'shoes'],
    search: ' a+b & c ',
    sort: ['unknown', 'asc'],
    session_id: 'example',
  })
  assert.deepEqual(filters, expected)
  assert.deepEqual(
    readFilters(
      new URLSearchParams(
        'category=bags&category=shoes&sort=unknown&search=a%2Bb+%26+c&session_id=example',
      ),
    ),
    expected,
  )
  assert.equal(
    catalogPath('/products', filters),
    '/products?category=bags&search=a%2Bb+%26+c',
  )
})
test('product links preserve a selected pair and omit the default variant', () => {
  const product = { id: 1, sizes: ['s', 'm+'], colors: ['red', 'blue & white'] }
  assert.equal(productPath(product, 's', 'red'), '/products/1')
  assert.equal(
    productPath(product, 'm+', 'blue & white'),
    '/products/1?size=m%2B&color=blue+%26+white',
  )
})

test('card links restore the same size and color on a direct visit', () => {
  const product = { id: 7, sizes: ['38', '39'], colors: ['gray', 'white'] }
  for (const size of product.sizes) {
    for (const color of product.colors) {
      const path = productPath(product, size, color)
      const query = new URL(path, 'https://store.test').searchParams
      assert.deepEqual(
        resolveVariant(product, query.get('size'), query.get('color')),
        {
          selectedSize: size,
          selectedColor: color,
        },
      )
    }
  }
})

test('an unavailable option falls back without resetting the other choice', () => {
  const product = { sizes: ['s', 'm'], colors: ['gray', 'white'] }
  assert.deepEqual(resolveVariant(product, 'xl', 'white'), {
    selectedSize: 's',
    selectedColor: 'white',
  })
  assert.deepEqual(resolveVariant(product, 'm', 'red'), {
    selectedSize: 'm',
    selectedColor: 'gray',
  })
})
