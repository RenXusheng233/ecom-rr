import 'dotenv/config'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { PrismaService } from '../src/database/prisma.service'
import {
  exportCatalog,
  importCatalog,
  parseCatalog,
} from '../prisma/catalog-transfer'

const cloud = 'test-shop'
const base = 'https://res.cloudinary.com/test-shop/image/upload/v123/'
const slug = 'test-' + randomUUID()
const category = { slug, name: 'Test shoes' }
const shoe = {
  name: 'Demo sneaker',
  categorySlug: slug,
  description: 'A pair',
  shortDescription: 'Demo',
  price: 49,
  sizes: ['40', '41'],
  colors: ['gray', 'white'],
  images: { gray: base + 'original.png', white: base + 'white.png' },
}
const source = { categories: [category], products: [shoe] }

test('only a complete, unique, Cloudinary-backed catalog can be imported', () => {
  assert.deepEqual(parseCatalog(source, cloud), source)
  for (const gray of [
    '/products/1.png',
    base.replace(cloud, 'other') + 'image.png',
    base + '../image.png',
    base + 'bad.png?other=1',
    base.replace('https:', 'http:') + 'image.png',
    base.replace('cloudinary.com', 'cloudinary.com.example.org') + 'image.png',
  ]) {
    assert.throws(() =>
      parseCatalog(
        {
          ...source,
          products: [{ ...shoe, images: { ...shoe.images, gray } }],
        },
        cloud,
      ),
    )
  }
  for (const products of [
    [],
    [shoe, { ...shoe, name: 'DEMO SNEAKER ' }],
    [{ ...shoe, price: 0 }],
    [{ ...shoe, archivedAt: null }],
    [{ ...shoe, colors: ['gray'] }],
    [{ ...shoe, categorySlug: 'unknown' }],
    [{ ...shoe, images: { gray: shoe.images.gray } }],
  ])
    assert.throws(() => parseCatalog({ ...source, products }, cloud))
  assert.throws(() =>
    parseCatalog({ ...source, categories: [category, category] }, cloud),
  )
})

test('the CLI distinguishes file, validation and database errors without printing credentials', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'catalog-errors-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'input.json')
  function failure() {
    const result = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'prisma/catalog.ts', 'import', '--dry-run', path],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          STORE_CLOUDINARY_CLOUD_NAME: cloud,
          CATALOG_TARGET_URL:
            'postgresql://tester:do-not-log@127.0.0.1:1/example?application_name=private-value',
        },
      },
    )
    assert.equal(result.status, 1)
    assert.doesNotMatch(
      result.stdout + result.stderr,
      /do-not-log|private-value|sensitive-input/,
    )
    return result.stderr
  }
  assert.match(failure(), /file.*not found/i)
  writeFileSync(path, '{sensitive-input')
  assert.match(failure(), /invalid JSON/i)
  writeFileSync(
    path,
    JSON.stringify({
      ...source,
      products: [{ ...shoe, price: 'sensitive-input' }],
    }),
  )
  assert.match(failure(), /product 1.*invalid/i)
  writeFileSync(path, JSON.stringify(source))
  assert.match(failure(), /database.*(connection|connect|unreachable)/i)
})

test(
  'catalog import previews, preserves IDs, protects conflicting records and converges',
  {
    skip: !process.env.STORE_DATABASE_URL,
  },
  async (t) => {
    const url = new URL(process.env.STORE_DATABASE_URL!)
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    const db = new PrismaService()
    const second = { slug: slug + '-bags', name: 'Test bags' }
    const bag = { ...shoe, categorySlug: second.slug, name: 'Demo bag' }
    const input = parseCatalog(
      { categories: [category, second], products: [shoe, bag] },
      cloud,
    )
    const where = { categorySlug: { in: [slug, second.slug] } }
    t.after(async () => {
      await db.product.deleteMany({ where })
      await db.category.deleteMany({ where: { slug: where.categorySlug } })
      await db.$disconnect()
    })
    await db.category.create({ data: category })
    const current = await db.product.create({
      data: {
        ...shoe,
        colors: ['gray'],
        sizes: ['41', '40'],
        images: { gray: base + 'duplicate.png' },
      },
    })
    const target = 'local-test'
    const options = { target, cloud }
    const read = () =>
      db.product.findUniqueOrThrow({ where: { id: current.id } })
    await t.test(
      'image errors identify the failing check without revealing URLs',
      async (ctx) => {
        let reason: Error | Response = new DOMException(
          'sensitive-input',
          'TimeoutError',
        )
        ctx.mock.method(globalThis, 'fetch', async () => {
          if (reason instanceof Error) throw reason
          return reason
        })
        for (const [error, expected] of [
          [reason, /Cloudinary image 1.*timed out/i],
          [new TypeError('sensitive-input'), /Cloudinary image 1.*network/i],
          [
            new Response('sensitive-input', { status: 503 }),
            /Cloudinary image 1.*HTTP 503/i,
          ],
        ] as const) {
          reason = error
          await assert.rejects(
            importCatalog(db, input, options),
            (e: Error) => {
              assert.doesNotMatch(e.message, /sensitive-input|https:/)
              assert.match(e.message, expected)
              return true
            },
          )
        }
      },
    )
    let duplicateBytes = 'different'
    t.mock.method(
      globalThis,
      'fetch',
      async (url: string) =>
        new Response(url.endsWith('duplicate.png') ? duplicateBytes : 'same', {
          headers: { 'content-type': 'image/png' },
        }),
    )
    await assert.rejects(importCatalog(db, input, options), /image conflict/i)
    duplicateBytes = 'same'
    const preview = await importCatalog(db, input, options)
    assert.equal(preview.categories.length, 1)
    assert.equal(preview.create.length, 1)
    assert.equal(preview.update.length, 1)
    assert.equal(preview.update[0]?.id, current.id)
    assert.deepEqual(await read(), current)
    assert.equal(await db.category.count({ where: { slug: second.slug } }), 0)
    const backups: unknown[] = []
    const apply = {
      ...options,
      review: preview.review,
      backup: (data: unknown) => {
        backups.push(data)
      },
    }
    await assert.rejects(
      importCatalog(
        db,
        { ...input, products: [shoe, { ...bag, price: 52 }] },
        apply,
      ),
      /review/i,
    )
    await assert.rejects(
      importCatalog(db, input, { ...apply, target: 'wrong' }),
      /review/i,
    )
    await assert.rejects(
      importCatalog(db, input, {
        ...apply,
        backup: () => {
          throw new Error('backup failed')
        },
      }),
      /backup failed/,
    )
    assert.deepEqual(await read(), current)
    await db.product.update({ where: { id: current.id }, data: { price: 50 } })
    await assert.rejects(importCatalog(db, input, apply), /conflict/i)
    await db.product.update({ where: { id: current.id }, data: { price: 49 } })
    await assert.rejects(importCatalog(db, input, apply), /review/i)
    assert.equal(backups.length, 0)
    const refreshed = await importCatalog(db, input, options)
    await importCatalog(db, input, { ...apply, review: refreshed.review })
    assert.equal(backups.length, 1)
    assert.ok(JSON.stringify(backups[0]).includes('duplicate.png'))
    const updated = await read()
    assert.deepEqual(updated.images, shoe.images)
    assert.deepEqual(updated.sizes, ['41', '40'])
    assert.deepEqual(updated.colors, ['gray', 'white'])
    assert.equal(await db.product.count({ where }), 2)
    const repeat = await importCatalog(db, input, options)
    assert.deepEqual(
      [repeat.create.length, repeat.update.length, repeat.categories.length],
      [0, 0, 0],
    )
    await importCatalog(db, input, { ...apply, review: repeat.review })
    assert.equal(backups.length, 1)
    assert.deepEqual(await read(), updated)
    await assert.rejects(
      importCatalog(
        db,
        { ...source, categories: [{ ...category, name: 'Different' }] },
        options,
      ),
      /category conflict/i,
    )
    const duplicate = await db.product.create({ data: shoe })
    await assert.rejects(importCatalog(db, input, options), /ambiguous/i)
    await db.product.delete({ where: { id: duplicate.id } })
    await db.product.update({
      where: { id: current.id },
      data: { archivedAt: new Date() },
    })
    await assert.rejects(importCatalog(db, input, options), /archived/i)
    const catalog = await exportCatalog(db)
    assert.equal(
      catalog.products.some((p) => p.categorySlug === slug),
      false,
    )
    assert.equal(
      catalog.categories.some((c) => c.slug === slug),
      false,
    )
    assert.deepEqual(
      catalog.products.find((p) => p.categorySlug === second.slug),
      bag,
    )
  },
)
