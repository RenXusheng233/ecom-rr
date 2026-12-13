import { Module } from '@nestjs/common'
import { DatabaseModule } from '../../database/database.module'
import { StoreAuthModule } from '../auth/store-auth.module'
import { CheckoutModule } from '../checkout/checkout.module'
import { AdminPaymentIssuesController } from './admin-payment-issues.controller'
import { StripeDisputeService } from './stripe-dispute.service'
import { StripeOrderConfirmationService } from './stripe-order-confirmation.service'
import { StripeRefundService } from './stripe-refund.service'
import { StripeWebhookInboxService } from './stripe-webhook-inbox.service'
import { StripeWebhookController } from './stripe-webhook.controller'
import { StripeWebhookWorker } from './stripe-webhook.worker'

@Module({
  imports: [DatabaseModule, CheckoutModule, StoreAuthModule],
  controllers: [StripeWebhookController, AdminPaymentIssuesController],
  providers: [
    StripeWebhookInboxService,
    StripeOrderConfirmationService,
    StripeRefundService,
    StripeDisputeService,
    StripeWebhookWorker,
  ],
})
export class PaymentsModule {}
