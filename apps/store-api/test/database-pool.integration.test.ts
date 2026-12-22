import assert from 'node:assert/strict'
import test from 'node:test'
import { createPrismaAdapter } from '../src/database/prisma-adapter'

test('only Vercel instances get a small pool with a bounded connection wait', async () => {
  const original = process.env
  // Inspect the real driver pool without opening any network connections.
  const connectionString = 'postgresql://127.0.0.1:1/pool_test'
  try {
    for (const hosted of [false, true]) {
      process.env = {
        ...original,
        VERCEL: hosted ? '1' : '0',
        STORE_DATABASE_URL: connectionString,
      }
      const adapter = await createPrismaAdapter().connect()
      try {
        const pool = adapter.underlyingDriver()
        assert.equal(pool.options.connectionString, connectionString)
        if (hosted) {
          assert.equal(pool.options.max, 5)
          assert.equal(pool.options.connectionTimeoutMillis, 10_000)
          assert.equal(pool.options.idleTimeoutMillis, 5_000)
        } else {
          assert.equal(pool.options.connectionTimeoutMillis, undefined)
        }
      } finally {
        await adapter.dispose()
      }
    }
  } finally {
    process.env = original
  }
})
