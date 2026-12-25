import {
  BadRequestException,
  Body,
  Controller,
  Header,
  HttpCode,
  Post,
  UseGuards,
} from '@nestjs/common'
import { LocalAdminGuard } from '../auth/local-session.guard'
import { ProductImageUpload } from '../storage/product-image-upload'

@Controller('admin/product-images')
@UseGuards(LocalAdminGuard)
export class AdminProductImagesController {
  constructor(private readonly uploads: ProductImageUpload) {}

  @Post('prepare')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  prepare(@Body() body: unknown) {
    if (
      body !== undefined &&
      (!body ||
        typeof body !== 'object' ||
        Array.isArray(body) ||
        Object.keys(body).length)
    ) {
      throw new BadRequestException({ error: 'UNEXPECTED_UPLOAD_PARAMETERS' })
    }
    return this.uploads.prepare()
  }
}
