import { Module } from '@nestjs/common'
import { DatabaseModule } from '../../database/database.module'
import { StoreAuthModule } from '../auth/store-auth.module'
import { StorageModule } from '../storage/storage.module'
import { AdminCategoriesController } from './admin-categories.controller'
import { AdminProductImagesController } from './admin-product-images.controller'
import { AdminProductsController } from './admin-products.controller'
import { CatalogController } from './catalog.controller'
import { CatalogService } from './catalog.service'

@Module({
  imports: [DatabaseModule, StoreAuthModule, StorageModule],
  controllers: [
    AdminProductsController,
    CatalogController,
    AdminCategoriesController,
    AdminProductImagesController,
  ],
  providers: [CatalogService],
  exports: [CatalogService],
})
export class CatalogModule {}
