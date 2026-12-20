import { Module } from '@nestjs/common'
import { CloudinaryProductImageUpload } from './cloudinary-product-image-upload'
import { LocalProductImageStorage } from './local-product-image-storage'
import { ProductImageStorage } from './product-image-storage'
import { ProductImageUpload } from './product-image-upload'

@Module({
  providers: [
    { provide: ProductImageStorage, useClass: LocalProductImageStorage },
    { provide: ProductImageUpload, useClass: CloudinaryProductImageUpload },
  ],
  exports: [ProductImageStorage, ProductImageUpload],
})
export class StorageModule {}
