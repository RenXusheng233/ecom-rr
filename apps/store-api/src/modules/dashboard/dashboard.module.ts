import { Module } from '@nestjs/common'
import { DatabaseModule } from '../../database/database.module'
import { StoreAuthModule } from '../auth/store-auth.module'
import { CatalogModule } from '../catalog/catalog.module'
import { DashboardController } from './dashboard.controller'

@Module({
  imports: [CatalogModule, DatabaseModule, StoreAuthModule],
  controllers: [DashboardController],
})
export class DashboardModule {}
