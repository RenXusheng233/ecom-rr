import 'dotenv/config'
import assert from 'node:assert/strict'
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import test from 'node:test'

const adminOrigin = 'http://localhost:3001'
const issuer = 'https://store-api-catalog-test.clerk.accounts.dev'

type Category = { id: number; name: string; slug: string }

test(
  'protects and manages the PostgreSQL catalog categories over HTTP',
  { skip: !process.env.STORE_DATABASE_URL && 'STORE_DATABASE_URL is required' },
  async (t) => {
    const database = new URL(process.env.STORE_DATABASE_URL!)
    assert.ok(
      ['localhost', '127.0.0.1', '[::1]'].includes(database.hostname),
      'Category write tests require a local database',
    )
    const { publicKey, privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
    })
    process.env.STORE_ADMIN_ORIGIN = adminOrigin
    process.env.CLERK_PUBLISHABLE_KEY = `pk_test_${Buffer.from(`${new URL(issuer).host}$`).toString('base64')}`
    process.env.CLERK_JWT_KEY = publicKey
      .export({ type: 'spki', format: 'pem' })
      .toString()
    process.env.CLERK_SECRET_KEY = 'sk_test_catalog_test_fixture'

    function sessionToken(role: string, origin: string | null = adminOrigin) {
      const now = Math.floor(Date.now() / 1000)
      const encode = (value: object) =>
        Buffer.from(JSON.stringify(value)).toString('base64url')
      const header = encode({ alg: 'RS256', typ: 'JWT', kid: 'catalog-test' })
      const payload = encode({
        iss: issuer,
        sub: 'user_catalog_test',
        sid: 'sess_catalog_test',
        azp: origin ?? undefined,
        iat: now,
        nbf: now - 1,
        exp: now + 60,
        metadata: { role },
      })
      const message = `${header}.${payload}`
      return `${message}.${sign('RSA-SHA256', Buffer.from(message), privateKey).toString('base64url')}`
    }

    const { createStoreApp } =
      require('../dist/create-store-app.js') as typeof import('../src/create-store-app')
    const { PrismaService } =
      require('../dist/database/prisma.service.js') as typeof import('../src/database/prisma.service')
    const app = await createStoreApp({ logger: false })
    const prisma = app.get(PrismaService)
    const productIds: number[] = []
    const categoryIds: number[] = []
    t.after(async () => {
      try {
        await prisma.product.deleteMany({ where: { id: { in: productIds } } })
        await prisma.category.deleteMany({ where: { id: { in: categoryIds } } })
      } finally {
        await app.close()
      }
    })
    await app.listen(0, '127.0.0.1')
    const baseUrl = await app.getUrl()

    function request(
      path: string,
      method: string,
      token?: string,
      body?: object,
    ) {
      return fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          ...(token && { Authorization: `Bearer ${token}` }),
          ...(body && { 'Content-Type': 'application/json' }),
        },
        body: body && JSON.stringify(body),
      })
    }

    const admin = sessionToken('admin')
    const customer = sessionToken('user')
    const unique = `catalog-test-${randomUUID()}`

    await t.test(
      'allows the configured Admin origin to send bearer-token writes',
      async () => {
        async function preflight(origin: string) {
          return fetch(`${baseUrl}/categories/1`, {
            method: 'OPTIONS',
            headers: {
              Origin: origin,
              'Access-Control-Request-Method': 'PUT',
              'Access-Control-Request-Headers': 'authorization, content-type',
            },
          })
        }
        const allowed = await preflight(adminOrigin)
        assert.equal(allowed.status, 204)
        assert.equal(
          allowed.headers.get('access-control-allow-origin'),
          adminOrigin,
        )
        assert.match(
          allowed.headers.get('access-control-allow-headers') ?? '',
          /authorization/i,
        )
        assert.equal(
          (await preflight('http://localhost:3002')).headers.get(
            'access-control-allow-origin',
          ),
          null,
        )
      },
    )

    await t.test(
      'rejects signed-out and non-admin requests on every admin route',
      async () => {
        for (const [path, method, body] of [
          ['/categories/admin', 'GET'],
          ['/categories', 'POST', { name: 'Unauthorized', slug: unique }],
          [
            '/categories/2147483647',
            'PUT',
            { name: 'Unauthorized', slug: unique },
          ],
          ['/categories/2147483647', 'DELETE'],
        ] as const) {
          assert.equal(
            (await request(path, method, undefined, body)).status,
            401,
          )
          assert.equal(
            (await request(path, method, customer, body)).status,
            403,
          )
        }
        const publicResponse = await request('/categories', 'GET')
        assert.equal(publicResponse.status, 200)
        const publicCategories = (await publicResponse.json()) as Category[]
        assert.ok(!publicCategories.some(({ slug }) => slug === unique))
      },
    )

    await t.test(
      'rejects forged signatures and tokens without the configured origin',
      async () => {
        for (const token of [
          admin.replace(/\.[^.]+$/, '.eA'),
          sessionToken('admin', 'http://localhost:3002'),
          sessionToken('admin', null),
        ]) {
          assert.equal(
            (await request('/categories/admin', 'GET', token)).status,
            401,
          )
        }
      },
    )

    await t.test(
      'accepts the bearer scheme regardless of capitalization',
      async () => {
        const response = await fetch(`${baseUrl}/categories/admin`, {
          headers: { Authorization: `bearer ${admin}` },
        })
        assert.equal(response.status, 200)
      },
    )

    await t.test(
      'creates a validated category and deletes it while it is empty',
      async () => {
        const invalid = await request('/categories', 'POST', admin, {
          name: 'A reserved category',
          slug: ' All ',
        })
        assert.equal(invalid.status, 400)
        assert.equal((await invalid.json()).error, 'Invalid category')

        const body = { name: 'Accessories Preview', slug: `${unique}-empty` }
        const created = await request('/categories', 'POST', admin, {
          ...body,
          name: ` ${body.name} `,
        })
        assert.equal(created.status, 201)
        const category = (await created.json()) as Category
        categoryIds.push(category.id)
        assert.deepEqual(category, { id: category.id, ...body })
        assert.equal(
          (await request('/categories', 'POST', admin, body)).status,
          409,
        )

        const deleted = await request(
          `/categories/${category.id}`,
          'DELETE',
          admin,
        )
        assert.equal(deleted.status, 200)
        assert.deepEqual(await deleted.json(), category)
        assert.equal(
          (await request(`/categories/${category.id}`, 'DELETE', admin)).status,
          404,
        )
      },
    )

    await t.test(
      'renames a category, keeps its product linked, and returns 409 if deleted',
      async () => {
        const category = await prisma.category.create({
          data: { name: 'Demo Shoes', slug: unique },
        })
        categoryIds.push(category.id)
        const product = await prisma.product.create({
          data: {
            name: 'Demo Sneaker',
            shortDescription: 'A sample for the Admin category tests.',
            description: 'A sample sneaker for the Admin category tests.',
            price: 45,
            colors: ['gray'],
            sizes: ['40'],
            images: { gray: '/products/6g.png' },
            categorySlug: category.slug,
            createdAt: new Date('2026-01-02T00:00:00.001Z'),
          },
        })
        productIds.push(product.id)

        const adminList = await request('/categories/admin', 'GET', admin)
        assert.equal(adminList.status, 200)
        const categories = (await adminList.json()) as (Category & {
          productCount: number
        })[]
        assert.deepEqual(
          categories.find(({ id }) => id === category.id),
          {
            ...category,
            productCount: 1,
          },
        )

        const edit = { name: 'Demo Footwear', slug: `${unique}-renamed` }
        const changed = await request(
          `/categories/${category.id}`,
          'PUT',
          admin,
          edit,
        )
        assert.equal(changed.status, 200)
        const expected = { id: category.id, ...edit }
        assert.deepEqual(await changed.json(), expected)

        const publicList = (await (
          await request('/categories', 'GET')
        ).json()) as Category[]
        assert.deepEqual(
          publicList.find(({ id }) => id === category.id),
          expected,
        )
        const filtered = await request(`/products?category=${edit.slug}`, 'GET')
        assert.equal(filtered.status, 200)
        assert.deepEqual(
          ((await filtered.json()) as { id: number }[]).map(({ id }) => id),
          [product.id],
        )
        assert.deepEqual(
          await (
            await request(`/products?category=${category.slug}`, 'GET')
          ).json(),
          [],
        )

        const rejected = await request(
          `/categories/${category.id}`,
          'DELETE',
          admin,
        )
        assert.equal(rejected.status, 409)
        assert.match((await rejected.json()).error, /still has products/)
      },
    )

    await t.test(
      'returns 400 for an invalid ID and 404 for a missing category',
      async () => {
        const body = { name: 'Missing', slug: unique }
        assert.equal(
          (await request('/categories/2147483648', 'PUT', admin, body)).status,
          400,
        )
        assert.equal(
          (await request('/categories/2147483647', 'PUT', admin, body)).status,
          404,
        )
      },
    )
  },
)
