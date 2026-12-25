import { Prisma, PrismaClient } from '../src/generated/prisma/client'
import { createPrismaAdapter } from '../src/database/prisma-adapter'

const categories = [
  { name: 'Clothing', slug: 'clothing' },
  { name: 'Shoes', slug: 'shoes' },
]

const products = [
  {
    name: 'CoreFit T-Shirt',
    shortDescription: 'A lightweight everyday T-shirt.',
    description: 'A crew neck T-shirt for everyday wear.',
    price: 25,
    sizes: ['s', 'm', 'l'],
    colors: ['purple', 'green'],
    images: { purple: '/products/1p.png', green: '/products/1gr.png' },
    categorySlug: 'clothing',
    createdAt: new Date('2026-01-01T00:00:00Z'),
  },
  {
    name: 'Classic Denim',
    shortDescription: 'Straight-fit denim in blue or green.',
    description: 'A straight-leg pair of jeans with a classic rise.',
    price: 45,
    sizes: ['s', 'm', 'l'],
    colors: ['blue', 'green'],
    images: { blue: '/products/8b.png', green: '/products/8gr.png' },
    categorySlug: 'clothing',
    createdAt: new Date('2026-01-02T00:00:00Z'),
  },
  {
    name: 'Air Max Sneaker',
    shortDescription: 'A cushioned everyday sneaker.',
    description: 'An everyday sneaker with a cushioned heel and mesh upper.',
    price: 60,
    sizes: ['40', '42', '44'],
    colors: ['gray', 'white'],
    images: { gray: '/products/6g.png', white: '/products/6w.png' },
    categorySlug: 'shoes',
    createdAt: new Date('2026-01-03T00:00:00Z'),
  },
]

async function seed() {
  const prisma = new PrismaClient({ adapter: createPrismaAdapter() })

  try {
    await prisma.$transaction(
      async (tx) => {
        await tx.category.createMany({ data: categories, skipDuplicates: true })

        for (const product of products) {
          const existing = await tx.product.findFirst({
            where: { categorySlug: product.categorySlug, name: product.name },
            select: { id: true },
          })
          if (!existing) {
            await tx.product.create({ data: product })
          }
        }
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    )
  } finally {
    await prisma.$disconnect()
  }
}

seed().catch((error: unknown) => {
  console.error(error)
  process.exitCode = 1
})
