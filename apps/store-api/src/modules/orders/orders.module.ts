import { Module } from '@nestjs/common'
import { DatabaseModule } from '../../database/database.module'
import { StoreAuthModule } from '../auth/store-auth.module'
import { OrdersController } from './orders.controller'

@Module({
  imports: [DatabaseModule, StoreAuthModule],
  controllers: [OrdersController],
})
export class OrdersModule {}
