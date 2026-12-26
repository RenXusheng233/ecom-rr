import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { CategoryFormSchema } from '@repo/types/category'
import type { ProductFormInput } from '@repo/types/product-form'
import type { Prisma, PrismaClient } from '../src/generated/prisma/client'
import { parseStoreProduct } from '../src/modules/catalog/product-input'

export class CatalogError extends Error {}

type Category = { name: string; slug: string }
type Catalog = { categories: Category[]; products: ProductFormInput[] }

function identity(product: Pick<ProductFormInput, 'categorySlug' | 'name'>) {
  return JSON.stringify([
    product.categorySlug,
    product.name.trim().toLowerCase(),
  ])
}

function checkImage(url: string, cloud: string) {
  const prefix = `https://res.cloudinary.com/${cloud}/image/upload/`
  if (
    !/^[\w-]+$/.test(cloud) ||
    !url.startsWith(prefix) ||
    !/^v[1-9]\d*\/(?:[\w-]+\/)*[\w-]+(?:\.[a-zA-Z0-9]+)?$/.test(
      url.slice(prefix.length),
    )
  ) {
    throw new CatalogError(
      'Expected a versioned product image in the configured Cloudinary cloud.',
    )
  }
}

export function parseCatalog(value: unknown, cloud: string): Catalog {
  if (
    !value ||
    typeof value !== 'object' ||
    !('categories' in value) ||
    !Array.isArray(value.categories) ||
    !('products' in value) ||
    !Array.isArray(value.products) ||
    !value.products.length ||
    Object.keys(value).length !== 2
  )
    throw new CatalogError('Invalid or empty catalog.')
  const categorySchema = CategoryFormSchema.strict()
  const categories = value.categories.map((c: unknown, index: number) => {
    const result = categorySchema.safeParse(c)
    if (!result.success)
      throw new CatalogError(
        `Category ${index + 1} is invalid. Check its name and slug.`,
      )
    return result.data
  })
  const slugs = new Set(categories.map((c) => c.slug))
  if (slugs.size !== categories.length)
    throw new CatalogError('Duplicate category slug.')
  const seen = new Set<string>()
  const products = value.products.map((row: unknown, index: number) => {
    let product: ProductFormInput
    try {
      product = parseStoreProduct(row)
    } catch {
      throw new CatalogError(
        `Product ${index + 1} is invalid. Check the fields, price and variant images.`,
      )
    }
    const key = identity(product)
    if (
      !slugs.has(product.categorySlug) ||
      seen.has(key) ||
      !product.name.trim()
    ) {
      throw new CatalogError('Missing category or ambiguous source product.')
    }
    seen.add(key)
    const { images, colors, sizes } = product
    if (
      Object.keys(images).length !== colors.length ||
      new Set(colors).size !== colors.length ||
      new Set(sizes).size !== sizes.length
    )
      throw new CatalogError('Check image and variant counts.')
    for (const image of Object.values(images)) checkImage(image, cloud)
    return product
  })
  if (new Set(products.map((p) => p.categorySlug)).size !== categories.length)
    throw new CatalogError('Unused category in export.')
  return { categories, products }
}

export async function exportCatalog(db: PrismaClient) {
  const rows = await db.product.findMany({
    where: { archivedAt: null },
    orderBy: { id: 'asc' },
    select: {
      name: true,
      shortDescription: true,
      description: true,
      price: true,
      sizes: true,
      colors: true,
      images: true,
      categorySlug: true,
      category: { select: { slug: true, name: true } },
    },
  })
  const categories = new Map(
    rows.map((row) => [row.categorySlug, row.category]),
  )
  return {
    categories: [...categories.values()],
    products: rows.map(({ category, ...product }) => product),
  }
}

async function snapshot(tx: Prisma.TransactionClient) {
  return {
    categories: await tx.category.findMany({ orderBy: { id: 'asc' } }),
    products: await tx.product.findMany({ orderBy: { id: 'asc' } }),
  }
}
type Snapshot = Awaited<ReturnType<typeof snapshot>>

function plan(catalog: Catalog, before: Snapshot) {
  const categories = catalog.categories.filter((c) => {
    const existing = before.categories.find((row) => row.slug === c.slug)
    if (existing && existing.name !== c.name)
      throw new CatalogError(`Category conflict: ${c.slug}`)
    return !existing
  })
  const create: ProductFormInput[] = []
  const update: {
    id: number
    name: string
    colors: string[]
    images: Record<string, string>
    replaced: string[]
  }[] = []
  const comparisons: [string, string][] = []
  for (const product of catalog.products) {
    const matches = before.products.filter(
      (row) => identity(row) === identity(product),
    )
    if (matches.length > 1)
      throw new CatalogError(`Ambiguous target product: ${product.name}`)
    const current = matches[0]
    if (!current) {
      create.push(product)
      continue
    }
    if (current.archivedAt)
      throw new CatalogError(`Archived target product: ${product.name}`)
    // Preserve the hosted ID, default variant and size order. Never overwrite edited catalog details.
    if (
      current.name !== product.name ||
      current.price !== product.price ||
      current.shortDescription !== product.shortDescription ||
      current.description !== product.description ||
      !isDeepStrictEqual(
        [...current.sizes].sort(),
        [...product.sizes].sort(),
      ) ||
      current.colors.some((color) => !Object.hasOwn(product.images, color)) ||
      new Set(current.colors).size !== current.colors.length ||
      !current.images ||
      typeof current.images !== 'object' ||
      Array.isArray(current.images) ||
      Object.keys(current.images).length !== current.colors.length
    ) {
      throw new CatalogError(`Product conflict: ${product.name}`)
    }
    const added = product.colors.filter(
      (color) => !current.colors.includes(color),
    )
    const replaced: string[] = []
    for (const color of current.colors) {
      const from = current.images[color]
      const to = product.images[color]
      if (typeof from !== 'string' || !to)
        throw new CatalogError(`Image conflict: ${product.name}`)
      if (from !== to) {
        comparisons.push([from, to])
        replaced.push(color)
      }
    }
    if (added.length || replaced.length)
      update.push({
        id: current.id,
        name: current.name,
        colors: [...current.colors, ...added],
        images: product.images,
        replaced,
      })
  }
  return { categories, create, update, comparisons }
}

function digest(data: Uint8Array | string) {
  return createHash('sha256').update(data).digest('hex')
}

async function imageDigest(url: string, number: number) {
  const label = `Cloudinary image ${number}`
  try {
    const res = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) throw new CatalogError(`${label} returned HTTP ${res.status}.`)
    if (!res.headers.get('content-type')?.startsWith('image/'))
      throw new CatalogError(`${label} returned a non-image response.`)
    const bytes = new Uint8Array(await res.arrayBuffer())
    if (!bytes.length)
      throw new CatalogError(`${label} returned an empty file.`)
    return digest(bytes)
  } catch (error) {
    if (error instanceof CatalogError) throw error
    if (error instanceof Error && error.name === 'TimeoutError')
      throw new CatalogError(
        `${label} timed out after 15 seconds. Retry the dry run.`,
      )
    throw new CatalogError(
      `${label} could not be downloaded. Check the network and image URL.`,
    )
  }
}

async function verifyImages(
  catalog: Catalog,
  comparisons: [string, string][],
  cloud: string,
) {
  const urls = [
    ...new Set([
      ...catalog.products.flatMap((p) => Object.values(p.images)),
      ...comparisons.map(([old]) => old),
    ]),
  ]
  const hashes = new Map<string, string>()
  for (const url of urls) checkImage(url, cloud)
  for (let i = 0; i < urls.length; i += 4) {
    await Promise.all(
      urls.slice(i, i + 4).map(async (url, offset) => {
        hashes.set(url, await imageDigest(url, i + offset + 1))
      }),
    )
  }
  if (comparisons.some(([old, next]) => hashes.get(old) !== hashes.get(next)))
    throw new CatalogError(
      'Image conflict: the replacement has different contents.',
    )
  return urls.map((url) => hashes.get(url))
}

type ImportOptions = { target: string; cloud: string } & (
  | { review?: never; backup?: never }
  | { review: string; backup: (snapshot: Snapshot) => void }
)

export async function importCatalog(
  db: PrismaClient,
  input: unknown,
  options: ImportOptions,
) {
  const catalog = parseCatalog(input, options.cloud)
  const before = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`
    return snapshot(tx)
  })
  const { categories, create, update, comparisons } = plan(catalog, before)
  // Network checks finish before acquiring write locks.
  const hashes = await verifyImages(catalog, comparisons, options.cloud)
  const review = digest(
    JSON.stringify([options.target, catalog, before, hashes]),
  ).slice(0, 24)
  if (options.review !== undefined) {
    if (options.review !== review)
      throw new CatalogError('Review mismatch. Run a new dry run.')
    if (categories.length || create.length || update.length) {
      await db.$transaction(
        async (tx) => {
          await tx.$executeRaw`LOCK TABLE "Category", "Product" IN SHARE ROW EXCLUSIVE MODE NOWAIT`
          if (!isDeepStrictEqual(await snapshot(tx), before))
            throw new CatalogError('Catalog changed. Review again.')
          options.backup(before)
          if (categories.length)
            await tx.category.createMany({ data: categories })
          if (create.length) await tx.product.createMany({ data: create })
          for (const { id, colors, images } of update) {
            await tx.product.update({ where: { id }, data: { colors, images } })
          }
        },
        { timeout: 15000 },
      )
    }
  }
  return { categories, create, update, review }
}
