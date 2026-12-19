import { Module } from '@nestjs/common'
import { LocalProductImageStorage } from './local-product-image-storage'
import { ProductImageStorage } from './product-image-storage'

@Module({
  providers: [
    { provide: ProductImageStorage, useClass: LocalProductImageStorage },
  ],
  exports: [ProductImageStorage],
})
export class StorageModule {}
