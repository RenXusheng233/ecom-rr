import 'dotenv/config'
import { PrismaService } from '../src/database/prisma.service'
import { StripeCheckoutGateway } from '../src/modules/checkout/stripe-checkout.gateway'
import { backfillPaymentIntents } from '../src/modules/payments/payment-intent-backfill'

async function main() {
  const args = process.argv.slice(2)
  if (args.length > 1 || (args.length === 1 && args[0] !== '--apply')) {
    console.error(
      'Usage: pnpm --filter store-api backfill:payment-intents [--apply]',
    )
    process.exitCode = 1
    return
  }

  const apply = args[0] === '--apply'
  const prisma = new PrismaService()
  try {
    const report = await backfillPaymentIntents(
      prisma,
      new StripeCheckoutGateway(),
      { apply },
    )
    console.log(
      JSON.stringify({ mode: apply ? 'apply' : 'dry-run', ...report }, null, 2),
    )
    if (report.lookupFailed > 0) process.exitCode = 1
  } finally {
    await prisma.$disconnect()
  }
}

void main().catch(() => {
  console.error(
    'PaymentIntent backfill failed. Check the Store API database and Stripe sandbox configuration.',
  )
  process.exitCode = 1
})
