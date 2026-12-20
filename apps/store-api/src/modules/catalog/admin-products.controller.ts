import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common'
import type { IncomingMessage } from 'node:http'
import {
  ProductUpdateSchema,
  ProductWriteSchema,
} from '@repo/types/product-form'
import { LocalAdminGuard } from '../auth/local-session.guard'
import { sessionContext } from '../auth/session-http'
import { cloudinarySettingsAreEmpty } from '../storage/cloudinary-product-image-upload'
import { CatalogService } from './catalog.service'

// Remove this local exception when Admin sends signed receipts in Step 8.4.
function allowUnsignedImages(request: IncomingMessage) {
  return (
    cloudinarySettingsAreEmpty() &&
    sessionContext(request, 'ADMIN').localDevelopment
  )
}

function parseProductId(value: string) {
  const id = Number(value)
  if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) {
    throw new BadRequestException({ error: 'Invalid product ID' })
  }
  return id
}

@Controller('products')
@UseGuards(LocalAdminGuard)
export class AdminProductsController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('admin')
  @Header('Cache-Control', 'private, no-store')
  listProducts() {
    return this.catalog.listAdminProducts()
  }

  @Get('admin/:id')
  @Header('Cache-Control', 'private, no-store')
  getProduct(@Param('id') value: string) {
    return this.catalog.findAdminProduct(parseProductId(value))
  }

  @Post()
  createProduct(@Body() body: unknown, @Req() request: IncomingMessage) {
    const parsed = ProductWriteSchema.safeParse(body)
    if (!parsed.success) {
      throw new BadRequestException({
        error: 'Invalid product',
        issues: parsed.error.issues,
      })
    }
    return this.catalog.createProduct(parsed.data, allowUnsignedImages(request))
  }

  @Put(':id')
  updateProduct(
    @Param('id') value: string,
    @Body() body: unknown,
    @Req() request: IncomingMessage,
  ) {
    const id = parseProductId(value)
    const parsed = ProductUpdateSchema.safeParse(body)
    if (!parsed.success) {
      throw new BadRequestException({
        error: 'Invalid product',
        issues: parsed.error.issues,
      })
    }
    return this.catalog.updateProduct(
      id,
      parsed.data,
      allowUnsignedImages(request),
    )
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
