import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import type { Prisma } from '../../generated/prisma/client'

type ProductFilters = {
  category?: string
  search?: string
  sort?: string
  limit?: number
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

  listCategories() {
    return this.prisma.category.findMany()
  }
}
