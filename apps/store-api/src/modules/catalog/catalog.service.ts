import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import type { ProductFormInput } from '@repo/types/product-form'
import { PrismaService } from '../../database/prisma.service'
import { type Category, Prisma } from '../../generated/prisma/client'

type ProductFilters = {
  category?: string
  search?: string
  sort?: string
  limit?: number
}

type CategoryFields = Pick<Category, 'name' | 'slug'>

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
  constructor(private readonly prisma: PrismaService) {}

  listProducts({ category, search, sort, limit }: ProductFilters) {
    return this.prisma.product.findMany({
      where: {
        categorySlug: category,
        name:
          search === undefined
            ? undefined
            : { contains: search, mode: 'insensitive' },
      },
      orderBy: productOrder(sort),
      take: limit,
    })
  }

  findProduct(id: number) {
    return this.prisma.product.findUnique({ where: { id } })
  }

  listAdminProducts() {
    return this.prisma.product.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: { category: { select: { id: true, name: true, slug: true } } },
    })
  }

  async createProduct(data: ProductFormInput) {
    try {
      return await this.prisma.product.create({ data })
    } catch (error) {
      if (catalogWriteErrorCode(error) === 'P2003') {
        throw new BadRequestException({
          error: 'Selected category no longer exists',
        })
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
