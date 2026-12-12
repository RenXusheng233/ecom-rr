import 'dotenv/config'
import { createStoreApp } from './create-store-app'
import { StripeWebhookWorker } from './modules/payments/stripe-webhook.worker'

async function bootstrap() {
  const app = await createStoreApp()
  app.enableShutdownHooks()
  await app.listen(Number(process.env.PORT ?? 8004), '127.0.0.1')
  app.get(StripeWebhookWorker).start()
}

void bootstrap()
