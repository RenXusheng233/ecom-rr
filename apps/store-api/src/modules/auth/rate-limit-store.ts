import { Injectable } from '@nestjs/common'
import { createHash } from 'node:crypto'
import { PrismaService } from '../../database/prisma.service'
import { Prisma } from '../../generated/prisma/client'

@Injectable()
export class RateLimitStore {
  constructor(readonly prisma: PrismaService) {}

  // Keep IP addresses and usernames out of the throttle tables.
  key(scope: string, subject: string) {
    return createHash('sha256')
      .update(scope + ':' + subject)
      .digest('hex')
  }

  // All instances use the database clock. Tests can supply a deterministic timestamp.
  now() {
    return Prisma.sql`statement_timestamp()`
  }

  async consume(key: string, kind: 'ip' | 'username') {
    const ip = kind === 'ip'
    const limit = ip ? 30 : 5
    // The conflict update locks the current row before testing capacity.
    // A pending credential check occupies a slot until completion or expiry.
    const [window] = await this.prisma.$queryRaw<{ expiresAt: Date }[]>`
      WITH cleanup AS (
        DELETE FROM "AuthRateLimit" WHERE "key" IN (
          SELECT "key" FROM "AuthRateLimit"
          WHERE "expiresAt" <= statement_timestamp() AND "key" <> ${key}
          ORDER BY "expiresAt" LIMIT 16 FOR UPDATE SKIP LOCKED
        )
      )
      INSERT INTO "AuthRateLimit" AS bucket ("key", "count", pending, "expiresAt")
      VALUES (${key}, ${ip ? 1 : 0}, ${ip ? 0 : 1}, ${this.now()} + interval '1 minute')
      ON CONFLICT ("key") DO UPDATE SET
        "count" = excluded."count" + CASE WHEN bucket."expiresAt" <= ${this.now()} THEN 0 ELSE bucket."count" END,
        pending = excluded.pending + CASE WHEN bucket."expiresAt" <= ${this.now()} THEN 0 ELSE bucket.pending END,
        "expiresAt" = CASE WHEN bucket."expiresAt" <= ${this.now()} THEN excluded."expiresAt" ELSE bucket."expiresAt" END
      WHERE bucket."expiresAt" <= ${this.now()} OR bucket."count" + bucket.pending < ${limit}
      RETURNING "expiresAt"
    `
    return window
  }

  async finish(key: string, expiresAt: Date, success: boolean) {
    // A late result from an older window must not change the new window.
    await this.prisma.authRateLimit.updateMany({
      where: { key, expiresAt, pending: { gt: 0 } },
      data: {
        pending: { decrement: 1 },
        count: success ? 0 : { increment: 1 },
      },
    })
  }
}
