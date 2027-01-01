import { requireE2eEnvironment } from './e2e-environment'
import { PrismaService } from '../src/database/prisma.service'
import { hashPassword } from '../src/modules/auth/password'

// Only the disposable copy built by e2e/run.sh may create these accounts.
async function seedAccounts() {
  const { E2E_ADMIN_PASSWORD, E2E_CUSTOMER_PASSWORD } = requireE2eEnvironment()

  const prisma = new PrismaService()
  try {
    const passwordHash = await hashPassword(E2E_CUSTOMER_PASSWORD)
    await prisma.account.createMany({
      data: [
        {
          username: 'e2e_admin',
          role: 'ADMIN',
          passwordHash: await hashPassword(E2E_ADMIN_PASSWORD),
        },
        { username: 'e2e_customer', role: 'CUSTOMER', passwordHash },
        // Matching carts are recovered by account, including across browser tabs.
        { username: 'e2e_pay_desktop', role: 'CUSTOMER', passwordHash },
        { username: 'e2e_pay_mobile', role: 'CUSTOMER', passwordHash },
        { username: 'e2e_orders_desktop', role: 'CUSTOMER', passwordHash },
        { username: 'e2e_orders_mobile', role: 'CUSTOMER', passwordHash },
      ],
    })
  } finally {
    await prisma.$disconnect()
  }
}

void seedAccounts()
