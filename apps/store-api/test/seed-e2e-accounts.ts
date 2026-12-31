import { join } from 'node:path'
import { PrismaService } from '../src/database/prisma.service'
import { hashPassword } from '../src/modules/auth/password'

// Only the disposable copy built by e2e/run.sh may create these accounts.
async function seedAccounts() {
  const { E2E_DIR, E2E_ADMIN_PASSWORD, E2E_CUSTOMER_PASSWORD } = process.env
  const database = URL.parse(process.env.STORE_DATABASE_URL ?? '')
  if (
    !E2E_DIR ||
    __dirname !== join(E2E_DIR, 'store-api', 'test') ||
    database?.hostname !== '127.0.0.1' ||
    database.pathname !== '/store_e2e' ||
    !E2E_ADMIN_PASSWORD ||
    !E2E_CUSTOMER_PASSWORD
  ) {
    throw new Error('Use pnpm test:e2e with the disposable database')
  }

  const prisma = new PrismaService()
  try {
    await prisma.account.createMany({
      data: [
        {
          username: 'e2e_admin',
          role: 'ADMIN',
          passwordHash: await hashPassword(E2E_ADMIN_PASSWORD),
        },
        {
          username: 'e2e_customer',
          role: 'CUSTOMER',
          passwordHash: await hashPassword(E2E_CUSTOMER_PASSWORD),
        },
      ],
    })
  } finally {
    await prisma.$disconnect()
  }
}

void seedAccounts()
