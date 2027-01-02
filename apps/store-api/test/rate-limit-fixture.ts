import type { INestApplication } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import type { TestContext } from 'node:test'

// Test files share one database and loopback IP. Keep their limits independent
// and let existing Date mocks advance the windows without waiting in real time.
export function isolateRateLimits(t: TestContext, app: INestApplication) {
  const { RateLimitStore } =
    require('../dist/modules/auth/rate-limit-store.js') as typeof import('../src/modules/auth/rate-limit-store')
  const { Prisma } =
    require('../dist/generated/prisma/client.js') as typeof import('../src/generated/prisma/client')
  const store = app.get(RateLimitStore)
  const prefix = randomUUID()
  const key = store.key.bind(store)
  t.mock.method(store, 'key', (scope: string, subject: string) =>
    key(prefix + ':' + scope, subject),
  )
  t.mock.method(
    store,
    'now',
    () => Prisma.sql`${new Date().toISOString()}::timestamptz`,
  )
}
