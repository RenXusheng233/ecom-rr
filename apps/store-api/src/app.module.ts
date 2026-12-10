import { Module } from '@nestjs/common'
import { CatalogModule } from './modules/catalog/catalog.module'
import { CheckoutModule } from './modules/checkout/checkout.module'

@Module({
  imports: [CatalogModule, CheckoutModule],
})
export class AppModule {}
