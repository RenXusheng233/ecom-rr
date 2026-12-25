import { Injectable } from '@nestjs/common'
import { send } from '@vercel/queue'

export const stripeTopic = 'stripe-events'

@Injectable()
export class StripeEventQueue {
  async publish(eventId: string) {
    // A timed-out publish may have succeeded. Reuse the key on Stripe redelivery.
    let timer: NodeJS.Timeout | undefined
    try {
      await Promise.race([
        send(stripeTopic, { eventId }, { idempotencyKey: eventId }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('Queue publish timed out')),
            3000,
          )
        }),
      ])
    } finally {
      clearTimeout(timer)
    }
  }
}
