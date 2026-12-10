import { Module } from '@nestjs/common'
import { CatalogModule } from './modules/catalog/catalog.module'
import { CheckoutModule } from './modules/checkout/checkout.module'
import { PaymentsModule } from './modules/payments/payments.module'

@Module({
  imports: [CatalogModule, CheckoutModule, PaymentsModule],
})
export class AppModule {}
