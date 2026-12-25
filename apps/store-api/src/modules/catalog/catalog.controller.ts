import {
  BadRequestException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Query,
} from '@nestjs/common'
import { CatalogService } from './catalog.service'

function parsePositiveInteger(value: unknown) {
  if (typeof value !== 'string') return undefined

  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined
}

@Controller()
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('products')
  listProducts(@Query() query: Record<string, unknown>) {
    const { category, search, sort, limit } = query
    const parsedLimit = parsePositiveInteger(limit)
    if (limit !== undefined && parsedLimit === undefined) {
      throw new BadRequestException({ error: 'Invalid limit' })
    }
    if (
      (category !== undefined && typeof category !== 'string') ||
      (search !== undefined && typeof search !== 'string')
    ) {
      throw new BadRequestException({ error: 'Invalid catalog filter' })
    }

    return this.catalog.listProducts({
      category,
      search,
      sort: typeof sort === 'string' ? sort : undefined,
      limit: parsedLimit,
    })
  }

  @Get('products/:id')
  async getProduct(@Param('id') value: string) {
    const id = parsePositiveInteger(value)
    if (id === undefined || id > 2_147_483_647) {
      throw new BadRequestException({ error: 'Invalid product ID' })
    }

    const product = await this.catalog.findProduct(id)
    if (!product) {
      throw new NotFoundException({ error: 'Product not found' })
    }
    return product
  }

  @Get('categories')
  listCategories() {
    return this.catalog.listCategories()
  }
}
