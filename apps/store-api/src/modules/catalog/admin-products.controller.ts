import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common'
import { ProductUpdateSchema } from '@repo/types/product-form'
import { CatalogAdminGuard } from './catalog-admin.guard'
import { CatalogService } from './catalog.service'
import { parseStoreProduct } from './product-input'

function parseProductId(value: string) {
  const id = Number(value)
  if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) {
    throw new BadRequestException({ error: 'Invalid product ID' })
  }
  return id
}

@Controller('products')
@UseGuards(CatalogAdminGuard)
export class AdminProductsController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('admin')
  listProducts() {
    return this.catalog.listAdminProducts()
  }

  @Get('admin/:id')
  getProduct(@Param('id') value: string) {
    return this.catalog.findAdminProduct(parseProductId(value))
  }

  @Post()
  createProduct(@Body() body: unknown) {
    return this.catalog.createProduct(parseStoreProduct(body))
  }

  @Put(':id')
  updateProduct(@Param('id') value: string, @Body() body: unknown) {
    const id = parseProductId(value)
    const parsed = ProductUpdateSchema.safeParse(body)
    if (!parsed.success) {
      throw new BadRequestException({
        error: 'Invalid product',
        issues: parsed.error.issues,
      })
    }
    return this.catalog.updateProduct(id, parsed.data)
  }

  @Put(':id/archive')
  @HttpCode(204)
  setProductArchived(
    @Param('id') value: string,
    @Body('archived') archived: unknown,
  ) {
    const id = parseProductId(value)
    if (typeof archived !== 'boolean') {
      throw new BadRequestException({ error: 'Archived must be a boolean' })
    }
    return this.catalog.setProductArchived(id, archived)
  }
}
