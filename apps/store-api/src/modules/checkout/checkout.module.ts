import { Module } from '@nestjs/common'
import { DatabaseModule } from '../../database/database.module'
import { CatalogModule } from '../catalog/catalog.module'
import { CheckoutPricingService } from './checkout-pricing.service'
import { CheckoutSessionService } from './checkout-session.service'
import { StripeCheckoutGateway } from './stripe-checkout.gateway'

@Module({
  imports: [CatalogModule, DatabaseModule],
  providers: [
    CheckoutPricingService,
    CheckoutSessionService,
    StripeCheckoutGateway,
  ],
})
export class CheckoutModule {}
