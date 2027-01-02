import {
  HttpException,
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import type { Prisma } from '../../generated/prisma/client'
import { RateLimitStore } from './rate-limit-store'

function rateLimited(): never {
  throw new HttpException(
    { error: 'REGISTRATION_RATE_LIMITED' },
    HttpStatus.TOO_MANY_REQUESTS,
  )
}

function unavailable(): never {
  throw new ServiceUnavailableException({ error: 'REGISTRATION_UNAVAILABLE' })
}

@Injectable()
export class RegistrationLimiter {
  private inFlight = 0
  constructor(private readonly store: RateLimitStore) {}

  // Serialize admission and completion for one IP. Acquire the lock in a
  // separate statement so the next query sees the previous holder's commit.
  private async lock(tx: Prisma.TransactionClient, key: string) {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))::text`
  }

  private reserve(key: string) {
    return this.store.prisma.$transaction(async (tx) => {
      await this.lock(tx, key)
      const now = this.store.now()
      const id = randomUUID()
      const [slot] = await tx.$queryRaw<{ expiresAt: Date }[]>`
        WITH cleanup AS (
          DELETE FROM "RegistrationAttempt" WHERE id IN (
            SELECT id FROM "RegistrationAttempt"
            WHERE "expiresAt" <= statement_timestamp()
            ORDER BY "expiresAt" LIMIT 16 FOR UPDATE SKIP LOCKED
          )
        )
        INSERT INTO "RegistrationAttempt" (id, "ipKey", "attemptedAt", "expiresAt")
        SELECT ${id}::uuid, ${key}, ${now}, ${now} + interval '1 minute'
        FROM "RegistrationAttempt"
        WHERE "ipKey" = ${key} AND "expiresAt" > ${now}
        HAVING count(*) FILTER (WHERE "attemptedAt" > ${now} - interval '1 minute') < 5
           AND count(*) FILTER (WHERE reserved) < 10
        RETURNING "expiresAt"
      `
      return slot && { id, expiresAt: slot.expiresAt }
    })
  }

  async run<T>(
    ip: string,
    prepare: () => Promise<(tx: Prisma.TransactionClient) => Promise<T>>,
  ) {
    if (this.inFlight >= 4) {
      throw new ServiceUnavailableException({ error: 'REGISTRATION_BUSY' })
    }
    this.inFlight++
    try {
      const key = this.store.key('register', ip)
      const slot = await this.reserve(key).catch(unavailable)
      if (!slot) rateLimited()
      try {
        // Validate and hash outside the transaction, with a one-minute lease.
        const create = await prepare()
        return await this.store.prisma.$transaction(async (tx) => {
          await this.lock(tx, key)
          const result = await create(tx)
          const changed = await tx.$executeRaw`
            UPDATE "RegistrationAttempt" SET "expiresAt" = ${this.store.now()} + interval '1 hour'
            WHERE id = ${slot.id}::uuid AND reserved AND "expiresAt" > ${this.store.now()}
          `
          if (changed !== 1) unavailable()
          return result
        })
      } catch (error) {
        // Keep the attempt, release only an uncommitted hourly slot.
        await this.store.prisma.registrationAttempt
          .updateMany({
            where: slot,
            data: { reserved: false },
          })
          .catch(unavailable)
        if (error instanceof HttpException) throw error
        unavailable()
      }
    } finally {
      this.inFlight--
    }
  }
}
