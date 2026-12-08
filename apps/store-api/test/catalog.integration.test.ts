import 'dotenv/config'
import assert from 'node:assert/strict'
import test from 'node:test'
import { NestFactory } from '@nestjs/core'

test(
  'serves the read-only catalog over HTTP from PostgreSQL',
  { skip: !process.env.STORE_DATABASE_URL && 'STORE_DATABASE_URL is required' },
  async (t) => {
    const { AppModule } =
      require('../dist/app.module.js') as typeof import('../src/app.module')
    const app = await NestFactory.create(AppModule, { logger: false })
    t.after(() => app.close())
    await app.listen(0, '127.0.0.1')
    const baseUrl = await app.getUrl()

    const getJson = async <T>(path: string, status = 200): Promise<T> => {
      const response = await fetch(`${baseUrl}${path}`)
      assert.equal(response.status, status, path)
      return (await response.json()) as T
    }

    type CatalogProduct = { id: number; name: string; price: number }

    await t.test(
      'lists the seeded categories with their public fields',
      async () => {
        const categories =
          await getJson<{ id: number; name: string; slug: string }[]>(
            '/categories',
          )
        for (const [slug, name] of [
          ['clothing', 'Clothing'],
          ['shoes', 'Shoes'],
        ]) {
          const category = categories.find((entry) => entry.slug === slug)
          assert.ok(category)
          assert.equal(category.name, name)
          assert.ok(Number.isSafeInteger(category.id) && category.id > 0)
        }
      },
    )

    await t.test('filters by category and case-insensitive name', async () => {
      const products = await getJson<CatalogProduct[]>(
        '/products?category=clothing&search=DeNiM',
      )
      assert.deepEqual(
        products.map(({ name }) => name),
        ['Classic Denim'],
      )
      assert.deepEqual(
        await getJson('/products?category=clothing&search=Sneaker'),
        [],
      )
    })

    await t.test('sorts by price and applies the requested limit', async () => {
      const asc = await getJson<CatalogProduct[]>('/products?sort=asc&limit=2')
      const desc = await getJson<CatalogProduct[]>(
        '/products?sort=desc&limit=2',
      )
      assert.deepEqual(
        asc.map(({ price }) => price),
        [25, 45],
      )
      assert.deepEqual(
        desc.map(({ price }) => price),
        [60, 45],
      )
    })

    await t.test('uses newest by default and honors oldest first', async () => {
      const newest = await getJson<CatalogProduct[]>('/products?limit=1')
      const oldest = await getJson<CatalogProduct[]>(
        '/products?sort=oldest&limit=1',
      )
      assert.deepEqual(
        newest.map(({ name }) => name),
        ['Air Max Sneaker'],
      )
      assert.deepEqual(
        oldest.map(({ name }) => name),
        ['CoreFit T-Shirt'],
      )
    })

    await t.test(
      'returns the storefront product fields in the list and detail',
      async () => {
        const [product] = await getJson<CatalogProduct[]>(
          '/products?search=CoreFit',
        )
        assert.ok(product)
        assert.ok(Number.isSafeInteger(product.id) && product.id > 0)
        const detail = await getJson<CatalogProduct & { updatedAt: string }>(
          `/products/${product.id}`,
        )
        const { updatedAt, ...payload } = detail
        assert.equal(new Date(updatedAt).toISOString(), updatedAt)
        assert.deepEqual(payload, {
          id: product.id,
          name: 'CoreFit T-Shirt',
          shortDescription: 'A lightweight everyday T-shirt.',
          description: 'A crew neck T-shirt for everyday wear.',
          price: 25,
          sizes: ['s', 'm', 'l'],
          colors: ['purple', 'green'],
          images: { purple: '/products/1p.png', green: '/products/1gr.png' },
          categorySlug: 'clothing',
          createdAt: '2026-01-01T00:00:00.000Z',
        })
        assert.deepEqual(detail, product)
      },
    )

    await t.test('returns the legacy error for an invalid limit', async () => {
      for (const query of ['limit=0', 'limit=1&limit=2']) {
        assert.deepEqual(await getJson(`/products?${query}`, 400), {
          error: 'Invalid limit',
        })
      }
    })

    await t.test(
      'distinguishes an invalid product ID from a missing one',
      async () => {
        assert.deepEqual(await getJson('/products/invalid', 400), {
          error: 'Invalid product ID',
        })
        assert.deepEqual(await getJson('/products/2147483647', 404), {
          error: 'Product not found',
        })
      },
    )
  },
)
