import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common'
import { StripeOrderConfirmationService } from './stripe-order-confirmation.service'

const POLL_INTERVAL_MS = 5_000

@Injectable()
export class StripeOrderConfirmationWorker implements OnModuleDestroy {
  private readonly logger = new Logger(StripeOrderConfirmationWorker.name)
  private readonly shutdown = new AbortController()
  private timer?: NodeJS.Timeout
  private running?: Promise<void>

  constructor(private readonly confirmation: StripeOrderConfirmationService) {}

  start() {
    if (!this.timer) {
      this.timer = setInterval(() => this.poll(), POLL_INTERVAL_MS)
      this.poll()
    }
    return this.running
  }

  async onModuleDestroy() {
    clearInterval(this.timer)
    this.shutdown.abort()
    await this.running
  }

  private poll() {
    this.running ??= this.confirmation
      .processPending(this.shutdown.signal)
      .catch(() =>
        this.logger.error('Could not process the Stripe webhook inbox'),
      )
      .finally(() => {
        this.running = undefined
      })
  }
}
