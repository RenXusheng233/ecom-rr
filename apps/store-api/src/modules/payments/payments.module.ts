import { Module } from '@nestjs/common'
import { DatabaseModule } from '../../database/database.module'
import { StoreAuthModule } from '../auth/store-auth.module'
import { CheckoutModule } from '../checkout/checkout.module'
import { AdminPaymentIssuesController } from './admin-payment-issues.controller'
import { StripeOrderConfirmationService } from './stripe-order-confirmation.service'
import { StripeOrderConfirmationWorker } from './stripe-order-confirmation.worker'
import { StripeWebhookInboxService } from './stripe-webhook-inbox.service'
import { StripeWebhookController } from './stripe-webhook.controller'

@Module({
  imports: [DatabaseModule, CheckoutModule, StoreAuthModule],
  controllers: [StripeWebhookController, AdminPaymentIssuesController],
  providers: [
    StripeWebhookInboxService,
    StripeOrderConfirmationService,
    StripeOrderConfirmationWorker,
  ],
})
export class PaymentsModule {}
