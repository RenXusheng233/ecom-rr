import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common'
import { ProductUpdateSchema } from '@repo/types/product-form'
import { CatalogAdminGuard } from './catalog-admin.guard'
import { CatalogService } from './catalog.service'
import { parseStoreProduct } from './product-input'

@Controller('products')
@UseGuards(CatalogAdminGuard)
export class AdminProductsController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('admin')
  listProducts() {
    return this.catalog.listAdminProducts()
  }

  @Post()
  createProduct(@Body() body: unknown) {
    return this.catalog.createProduct(parseStoreProduct(body))
  }

  @Put(':id')
  updateProduct(@Param('id') value: string, @Body() body: unknown) {
    const id = Number(value)
    if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) {
      throw new BadRequestException({ error: 'Invalid product ID' })
    }

    const parsed = ProductUpdateSchema.safeParse(body)
    if (!parsed.success) {
      throw new BadRequestException({
        error: 'Invalid product',
        issues: parsed.error.issues,
      })
    }
    return this.catalog.updateProduct(id, parsed.data)
  }
}
