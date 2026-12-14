import { accountEmail, registrationSchema } from '@repo/types/registration'
import type { PrismaClient } from '../src/generated/prisma/client'
import { hashPassword } from '../src/modules/auth/password'

export class AdminCommandError extends Error {}

type Ask = (prompt: string, hidden?: boolean) => Promise<string>

export async function runAdminCommand(
  prisma: PrismaClient,
  action: string,
  ask: Ask,
) {
  if (action !== 'promote' && action !== 'demote' && action !== 'create') {
    throw new AdminCommandError('Unknown administrator command.')
  }
  const parsed = accountEmail.safeParse(await ask('Account email: '))
  if (!parsed.success) throw new AdminCommandError('Invalid account email.')
  const email = parsed.data

  if (action === 'create') {
    const password = await ask('Password (8–128 characters): ', true)
    if (!registrationSchema.safeParse({ email, password }).success) {
      throw new AdminCommandError('Invalid password.')
    }
    if (password !== (await ask('Repeat password: ', true))) {
      throw new AdminCommandError('Passwords do not match.')
    }
    if (
      (await ask(
        'Only after checking email ownership, type CREATE to provision this administrator: ',
      )) !== 'CREATE'
    ) {
      throw new AdminCommandError('Operation cancelled.')
    }
    const result = await prisma.account.createMany({
      data: [
        {
          email,
          passwordHash: await hashPassword(password),
          emailVerifiedAt: new Date(),
          role: 'ADMIN',
        },
      ],
      skipDuplicates: true,
    })
    if (result.count !== 1)
      throw new AdminCommandError('Account already exists. No changes made.')
    return
  }

  const confirmation = action.toUpperCase()
  if (
    (await ask(
      `Type ${confirmation} to change this account and revoke its sessions: `,
    )) !== confirmation
  ) {
    throw new AdminCommandError('Operation cancelled.')
  }
  const role = action === 'promote' ? 'ADMIN' : 'CUSTOMER'
  await prisma.$transaction(
    async (tx) => {
      // Serialize these rare operator writes so concurrent demotions cannot both pass the count.
      await tx.$executeRaw`LOCK TABLE "Account" IN SHARE ROW EXCLUSIVE MODE`
      const account = await tx.account.findUnique({ where: { email } })
      if (!account) throw new AdminCommandError('Account not found.')
      if (account.role === role)
        throw new AdminCommandError('Account already has this role.')
      if (role === 'ADMIN') {
        if (account.disabledAt)
          throw new AdminCommandError('Account is disabled.')
        if (!account.emailVerifiedAt || !account.passwordHash) {
          throw new AdminCommandError(
            'Promotion requires a verified account with a password.',
          )
        }
      } else {
        const remaining = await tx.account.count({
          where: {
            id: { not: account.id },
            role: 'ADMIN',
            disabledAt: null,
            emailVerifiedAt: { not: null },
            passwordHash: { not: null },
          },
        })
        if (remaining === 0)
          throw new AdminCommandError(
            'Cannot demote the last active administrator.',
          )
      }
      await tx.account.update({ where: { id: account.id }, data: { role } })
      await tx.authSession.updateMany({
        where: { accountId: account.id, revokedAt: null },
        data: { revokedAt: new Date() },
      })
    },
    { isolationLevel: 'ReadCommitted' },
  )
}
