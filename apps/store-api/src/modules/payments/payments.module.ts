import { Module } from '@nestjs/common'
import { DatabaseModule } from '../../database/database.module'
import { CheckoutModule } from '../checkout/checkout.module'
import { StripeOrderConfirmationService } from './stripe-order-confirmation.service'
import { StripeOrderConfirmationWorker } from './stripe-order-confirmation.worker'
import { StripeWebhookInboxService } from './stripe-webhook-inbox.service'
import { StripeWebhookController } from './stripe-webhook.controller'

@Module({
  imports: [DatabaseModule, CheckoutModule],
  controllers: [StripeWebhookController],
  providers: [
    StripeWebhookInboxService,
    StripeOrderConfirmationService,
    StripeOrderConfirmationWorker,
  ],
})
export class PaymentsModule {}
