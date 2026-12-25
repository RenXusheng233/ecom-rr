import { Module } from '@nestjs/common'
import { DatabaseModule } from '../../database/database.module'
import { StoreAuthModule } from '../auth/store-auth.module'
import { CatalogModule } from '../catalog/catalog.module'
import { CheckoutPricingService } from './checkout-pricing.service'
import { CheckoutSessionService } from './checkout-session.service'
import { CheckoutSessionsController } from './checkout-sessions.controller'
import { StripeCheckoutGateway } from './stripe-checkout.gateway'

@Module({
  imports: [CatalogModule, DatabaseModule, StoreAuthModule],
  controllers: [CheckoutSessionsController],
  providers: [
    CheckoutPricingService,
    CheckoutSessionService,
    StripeCheckoutGateway,
  ],
  exports: [StripeCheckoutGateway],
})
export class CheckoutModule {}
