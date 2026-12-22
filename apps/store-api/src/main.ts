import 'dotenv/config'
// Vercel's NestJS builder checks the entry file for a direct core import.
import '@nestjs/core'
import { createStoreApp } from './create-store-app'
import { StripeWebhookWorker } from './modules/payments/stripe-webhook.worker'

async function bootstrap() {
  if (process.argv.includes('--local-development')) {
    process.env.NODE_ENV ??= 'development'
  }
  const app = await createStoreApp()
  const isVercel = process.env.VERCEL === '1'
  if (!isVercel) app.enableShutdownHooks()
  await app.listen(Number(process.env.PORT ?? 8004), '127.0.0.1')
  if (!isVercel) app.get(StripeWebhookWorker).start()
}

void bootstrap()
