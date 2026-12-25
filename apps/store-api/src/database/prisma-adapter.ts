import 'dotenv/config'
import { PrismaPg } from '@prisma/adapter-pg'

// Each warm API or queue instance owns a pool. Allow time for Neon to wake up.
const vercelPool = {
  max: 5,
  connectionTimeoutMillis: 10_000,
  idleTimeoutMillis: 5_000,
}

export const createPrismaAdapter = () => {
  const connectionString = process.env.STORE_DATABASE_URL
  if (!connectionString) {
    throw new Error('STORE_DATABASE_URL is required')
  }

  return new PrismaPg({
    connectionString,
    ...(process.env.VERCEL === '1' ? vercelPool : {}),
  })
}
