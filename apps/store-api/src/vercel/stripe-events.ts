import { NestFactory } from '@nestjs/core'
import { QueueClient } from '@vercel/queue'
import { PaymentsModule } from '../modules/payments/payments.module'
import { stripeTopic } from '../modules/payments/stripe-event-queue'
import { StripeWebhookWorker } from '../modules/payments/stripe-webhook.worker'

async function initialize() {
  const app = await NestFactory.createApplicationContext(PaymentsModule, {
    abortOnError: false,
  })
  return app.get(StripeWebhookWorker)
}

let ready: ReturnType<typeof initialize> | undefined

class PendingEvent extends Error {
  constructor(readonly nextAttemptAt: Date) {
    super('Stripe event still pending')
  }
}

export default new QueueClient().handleNodeCallback(
  async (message: unknown, metadata) => {
    if (
      metadata.topicName !== stripeTopic ||
      !message ||
      typeof message !== 'object' ||
      !('eventId' in message) ||
      typeof message.eventId !== 'string' ||
      !/^evt_[a-zA-Z0-9_-]+$/.test(message.eventId)
    ) {
      throw new Error('Invalid Stripe queue message')
    }

    ready ??= initialize().catch((error) => {
      ready = undefined
      throw error
    })
    const worker = await ready
    const nextAttemptAt = await worker.processById(message.eventId)
    // Returning normally acknowledges delivery, including when a processor
    // recorded a transient failure instead of throwing.
    if (nextAttemptAt) throw new PendingEvent(nextAttemptAt)
  },
  {
    visibilityTimeoutSeconds: 30,
    retry(error, metadata) {
      const delay =
        error instanceof PendingEvent
          ? Math.ceil((error.nextAttemptAt.getTime() - Date.now()) / 1000)
          : 5 * 2 ** (metadata.deliveryCount - 1)
      return { afterSeconds: Math.max(1, Math.min(300, delay)) }
    },
  },
)
