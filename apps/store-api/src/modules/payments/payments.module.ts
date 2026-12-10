import { Module } from '@nestjs/common'
import { DatabaseModule } from '../../database/database.module'
import { StripeWebhookInboxService } from './stripe-webhook-inbox.service'
import { StripeWebhookController } from './stripe-webhook.controller'

@Module({
  imports: [DatabaseModule],
  controllers: [StripeWebhookController],
  providers: [StripeWebhookInboxService],
})
export class PaymentsModule {}
