import { Module } from '@nestjs/common'
import { DatabaseModule } from '../../database/database.module'
import { StoreAuthModule } from '../auth/store-auth.module'
import { AdminCategoriesController } from './admin-categories.controller'
import { AdminProductsController } from './admin-products.controller'
import { CatalogController } from './catalog.controller'
import { CatalogService } from './catalog.service'

@Module({
  imports: [DatabaseModule, StoreAuthModule],
  controllers: [
    AdminProductsController,
    CatalogController,
    AdminCategoriesController,
  ],
  providers: [CatalogService],
  exports: [CatalogService],
})
export class CatalogModule {}
