import { Module } from '@nestjs/common'
import { CatalogModule } from './modules/catalog/catalog.module'
import { CheckoutModule } from './modules/checkout/checkout.module'
import { OrdersModule } from './modules/orders/orders.module'
import { PaymentsModule } from './modules/payments/payments.module'

@Module({
  imports: [CatalogModule, CheckoutModule, PaymentsModule, OrdersModule],
})
export class AppModule {}
