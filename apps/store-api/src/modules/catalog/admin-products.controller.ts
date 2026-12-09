import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  UseGuards,
} from '@nestjs/common'
import { ProductFormSchema } from '@repo/types/product-form'
import { CatalogAdminGuard } from './catalog-admin.guard'
import { CatalogService } from './catalog.service'

// Both catalog previews use next/image with these remote hosts.
const imageHosts = new Set([
  'res.cloudinary.com',
  'images.pexels.com',
  'img.clerk.com',
])

function isSupportedProductImage(source: string) {
  if (source !== source.trim()) return false
  if (source.startsWith('/')) {
    return !source.startsWith('//') && !source.includes('\\')
  }

  const url = URL.parse(source)
  return (
    url?.protocol === 'https:' &&
    imageHosts.has(url.hostname) &&
    !url.username &&
    !url.password
  )
}

const StoreProductFormSchema = ProductFormSchema.refine(
  ({ images }) => Object.values(images).every(isSupportedProductImage),
  {
    message: 'Use a local path or a supported HTTPS image URL.',
    path: ['images'],
  },
)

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
    const parsed = StoreProductFormSchema.safeParse(body)
    if (!parsed.success) {
      throw new BadRequestException({
        error: 'Invalid product',
        issues: parsed.error.issues,
      })
    }
    return this.catalog.createProduct(parsed.data)
  }
}
