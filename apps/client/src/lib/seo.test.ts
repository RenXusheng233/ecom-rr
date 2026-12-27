import assert from 'node:assert/strict'
import { test } from 'node:test'
import { listingMetadata, productMetadata, productJsonLd } from './seo'
import sitemap from '../app/sitemap'
import robots from '../app/robots'

const origin = 'https://ecom-rr-storefront.vercel.app'
const shoe = {
  id: 1,
  name: 'Sneakers',
  shortDescription: 'Everyday sneakers',
  description: 'Soft lining and a flexible sole.',
  categorySlug: 'shoes',
  price: 112,
  sizes: ['41'],
  colors: ['gray', 'white'],
  images: {
    gray: '/products/gray.png',
    white: 'https://res.cloudinary.com/example/white.png',
  },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-03-15T00:00:00.000Z',
}

test('home and catalog have distinct titles and clean canonical links for sorting', () => {
  const home = listingMetadata('/', {})
  const catalog = listingMetadata('/products', { sort: 'asc', category: 'All' })
  assert.notEqual(home.title, catalog.title)
  assert.equal(home.alternates?.canonical, origin + '/')
  assert.equal(catalog.alternates?.canonical, origin + '/products')
  assert.deepEqual(catalog.robots, { index: true, follow: true })
})

test('filtered results stay out of search and user input stays out of metadata', () => {
  for (const metadata of [
    listingMetadata('/', { category: 'shoes' }),
    listingMetadata('/products', { category: 'shoes' }),
    listingMetadata('/products', { search: ['private query', 'tee'] }),
  ]) {
    assert.deepEqual(metadata.robots, { index: false, follow: true })
    assert.equal(metadata.alternates?.canonical, undefined)
    assert.ok(!JSON.stringify(metadata).includes('private query'))
  }
})

test('product metadata and structured data identify the same demo product without a sale offer', () => {
  const metadata = productMetadata(shoe)
  assert.equal(metadata.alternates?.canonical, origin + '/products/1')
  assert.equal(metadata.openGraph?.url, metadata.alternates?.canonical)
  assert.match(String(metadata.title), /Sneakers/)
  assert.match(String(metadata.description), /demo/i)
  const data = JSON.parse(productJsonLd(shoe))
  assert.equal(data['@type'], 'Product')
  assert.equal(data.url, metadata.alternates?.canonical)
  assert.deepEqual(data.image, [origin + shoe.images.gray, shoe.images.white])
  assert.equal(data.offers, undefined)
  assert.equal(data.aggregateRating, undefined)
})

test('structured data round-trips catalog text without closing the script tag', () => {
  const name = 'Tee </script> <b>夏</b> & hat'
  const encoded = productJsonLd({ ...shoe, name })
  assert.ok(!encoded.includes('<'))
  assert.equal(JSON.parse(encoded).name, name)
})

test('robots points to a fresh sitemap containing only public pages and active products', async (t) => {
  assert.equal(robots().sitemap, origin + '/sitemap.xml')
  let active = [shoe]
  t.mock.method(globalThis, 'fetch', async () => Response.json(active))
  const pages = await sitemap()
  assert.deepEqual(
    pages.map((page) => page.url),
    [origin + '/', origin + '/products', origin + '/products/1'],
  )
  assert.equal(pages[2]?.lastModified, shoe.updatedAt)
  active = []
  assert.deepEqual(
    (await sitemap()).map((page) => page.url),
    [origin + '/', origin + '/products'],
  )
})

test('a catalog outage does not publish an empty product sitemap', async (t) => {
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(null, { status: 503 }),
  )
  await assert.rejects(sitemap())
})
