import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import type { ProductWriteInput } from '@repo/types/product-form'
import { PrismaService } from '../../database/prisma.service'
import { ProductImageUpload } from '../storage/product-image-upload'
import {
  type Category,
  type Product,
  Prisma,
} from '../../generated/prisma/client'
import { parseStoreProduct } from './product-input'

type ProductFilters = {
  category?: string
  search?: string
  sort?: string
  limit?: number
}

type CategoryFields = Pick<Category, 'name' | 'slug'>
const catalogProductOmit = { archivedAt: true } as const

function catalogWriteErrorCode(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError) return error.code

  // The PostgreSQL adapter can expose ON DELETE RESTRICT as a raw SQLSTATE.
  const cause = error instanceof Error ? error.cause : undefined
  if (cause && typeof cause === 'object' && 'originalCode' in cause) {
    return cause.originalCode
  }
}

function productOrder(sort?: string): Prisma.ProductOrderByWithRelationInput {
  switch (sort) {
    case 'asc':
      return { price: 'asc' }
    case 'desc':
      return { price: 'desc' }
    case 'oldest':
      return { createdAt: 'asc' }
    default:
      return { createdAt: 'desc' }
  }
}

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly uploads: ProductImageUpload,
  ) {}

  listProducts({ category, search, sort, limit }: ProductFilters) {
    return this.prisma.product.findMany({
      where: {
        archivedAt: null,
        categorySlug: category,
        name:
          search === undefined
            ? undefined
            : { contains: search, mode: 'insensitive' },
      },
      orderBy: productOrder(sort),
      take: limit,
      omit: catalogProductOmit,
    })
  }

  findProduct(id: number) {
    return this.prisma.product.findUnique({
      where: { id, archivedAt: null },
      omit: catalogProductOmit,
    })
  }

  findPurchasableProducts(
    ids: number[],
    database: Pick<Prisma.TransactionClient, 'product'> = this.prisma,
  ) {
    return database.product.findMany({
      where: { id: { in: ids }, archivedAt: null },
      select: { id: true, name: true, price: true, sizes: true, colors: true },
    })
  }

  listAdminProducts() {
    return this.prisma.product.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: { category: { select: { id: true, name: true, slug: true } } },
    })
  }

  async findAdminProduct(id: number) {
    const product = await this.prisma.product.findUnique({ where: { id } })
    if (!product) throw new NotFoundException({ error: 'Product not found' })
    return product
  }

  private async resolveImages(
    images: ProductWriteInput['images'],
    allowUnsigned: boolean,
    previous?: Prisma.JsonValue,
  ) {
    const existing =
      previous && typeof previous === 'object' && !Array.isArray(previous)
        ? previous
        : {}
    const resolved: Record<string, string> = {}
    for (const [color, image] of Object.entries(images)) {
      if (typeof image !== 'string') {
        resolved[color] = await this.uploads.verify(image)
        continue
      }
      if (
        !allowUnsigned &&
        image !== existing[color] &&
        URL.parse(image)?.hostname === 'res.cloudinary.com'
      ) {
        throw new BadRequestException({ error: 'IMAGE_RECEIPT_REQUIRED' })
      }
      resolved[color] = image
    }
    return resolved
  }

  async createProduct(input: ProductWriteInput, allowUnsigned = false) {
    const images = await this.resolveImages(input.images, allowUnsigned)
    const data = parseStoreProduct({ ...input, images })
    return this.writeProduct(() =>
      this.prisma.product.create({ data, omit: catalogProductOmit }),
    )
  }

  updateProduct(
    id: number,
    input: Partial<ProductWriteInput>,
    allowUnsigned = false,
  ) {
    return this.writeProduct(() =>
      this.prisma.$transaction(async (tx) => {
        // Validate the merged record after other writers have released this row.
        await tx.$queryRaw`SELECT "id" FROM "Product" WHERE "id" = ${id} FOR UPDATE`
        const current = await tx.product.findUniqueOrThrow({
          where: { id },
          select: {
            name: true,
            shortDescription: true,
            description: true,
            price: true,
            categorySlug: true,
            sizes: true,
            colors: true,
            images: true,
          },
        })
        const { images, ...changes } = input
        const data = images
          ? {
              ...changes,
              images: await this.resolveImages(
                images,
                allowUnsigned,
                current.images,
              ),
            }
          : changes
        parseStoreProduct({ ...current, ...data })
        return tx.product.update({
          where: { id },
          data,
          omit: catalogProductOmit,
        })
      }),
    )
  }

  async setProductArchived(id: number, archived: boolean) {
    const { count } = await this.prisma.product.updateMany({
      where: { id, archivedAt: archived ? null : { not: null } },
      data: { archivedAt: archived ? new Date() : null },
    })
    if (count > 0) return

    const product = await this.prisma.product.findUnique({
      where: { id },
      select: { id: true },
    })
    if (!product) throw new NotFoundException({ error: 'Product not found' })
  }

  private async writeProduct(
    write: () => Promise<Omit<Product, 'archivedAt'>>,
  ) {
    try {
      return await write()
    } catch (error) {
      switch (catalogWriteErrorCode(error)) {
        case 'P2003':
          throw new BadRequestException({
            error: 'Selected category no longer exists',
          })
        case 'P2025':
          throw new NotFoundException({ error: 'Product not found' })
      }
      throw error
    }
  }

  listCategories() {
    return this.prisma.category.findMany()
  }

  async listAdminCategories() {
    const categories = await this.prisma.category.findMany({
      orderBy: { id: 'desc' },
      include: { _count: { select: { products: true } } },
    })

    return categories.map(({ _count, ...category }) => ({
      ...category,
      productCount: _count.products,
    }))
  }

  createCategory(data: CategoryFields) {
    return this.writeCategory(() => this.prisma.category.create({ data }))
  }

  updateCategory(id: number, data: CategoryFields) {
    return this.writeCategory(() =>
      this.prisma.category.update({ where: { id }, data }),
    )
  }

  deleteCategory(id: number) {
    return this.writeCategory(() =>
      this.prisma.category.delete({ where: { id } }),
    )
  }

  private async writeCategory(write: () => Promise<Category>) {
    try {
      return await write()
    } catch (error) {
      switch (catalogWriteErrorCode(error)) {
        case 'P2002':
          throw new ConflictException({
            error: 'A category with this slug already exists.',
          })
        case '23001':
        case 'P2003':
          throw new ConflictException({
            error:
              'This category still has products. Move them to another category before deleting it.',
          })
        case 'P2025':
          throw new NotFoundException({ error: 'Category not found.' })
      }
      throw error
    }
  }
}
