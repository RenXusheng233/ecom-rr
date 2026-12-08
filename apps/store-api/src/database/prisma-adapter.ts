import 'dotenv/config'
import { PrismaPg } from '@prisma/adapter-pg'

export const createPrismaAdapter = () => {
  const connectionString = process.env.STORE_DATABASE_URL
  if (!connectionString) {
    throw new Error('STORE_DATABASE_URL is required')
  }

  return new PrismaPg({ connectionString })
}
