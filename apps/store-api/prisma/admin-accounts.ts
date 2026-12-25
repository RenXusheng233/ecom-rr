import { accountUsername, registrationSchema } from '@repo/types/registration'
import type { PrismaClient } from '../src/generated/prisma/client'
import { hashPassword } from '../src/modules/auth/password'

export class AdminCommandError extends Error {}

type Ask = (prompt: string, hidden?: boolean) => Promise<string>

export async function runAdminCommand(
  prisma: PrismaClient,
  action: string,
  ask: Ask,
) {
  if (!['promote', 'demote', 'create', 'reset-password'].includes(action)) {
    throw new AdminCommandError('Unknown administrator command.')
  }
  const parsed = accountUsername.safeParse(await ask('Account username: '))
  if (!parsed.success) throw new AdminCommandError('Invalid account username.')
  const username = parsed.data

  if (action === 'create' || action === 'reset-password') {
    const password = await ask('Password (8–128 characters): ', true)
    if (!registrationSchema.safeParse({ username, password }).success) {
      throw new AdminCommandError('Invalid password.')
    }
    if (password !== (await ask('Repeat password: ', true))) {
      throw new AdminCommandError('Passwords do not match.')
    }
    if (action === 'reset-password') {
      if (
        (await ask(
          'Type RESET to replace the administrator password and revoke all local sessions: ',
        )) !== 'RESET'
      ) {
        throw new AdminCommandError('Operation cancelled.')
      }
      const passwordHash = await hashPassword(password)
      await prisma.$transaction(async (tx) => {
        const account = await tx.account.findUnique({
          where: { username },
          select: { id: true, passwordHash: true },
        })
        if (!account?.passwordHash)
          throw new AdminCommandError('Active administrator required.')
        const changed = await tx.account.updateMany({
          where: {
            id: account.id,
            username,
            role: 'ADMIN',
            passwordHash: account.passwordHash,
            disabledAt: null,
            OR: [{ email: null }, { emailVerifiedAt: { not: null } }],
          },
          data: { passwordHash },
        })
        if (changed.count !== 1)
          throw new AdminCommandError('Active administrator required.')
        await tx.authSession.updateMany({
          where: { accountId: account.id, revokedAt: null },
          data: { revokedAt: new Date() },
        })
      })
      return
    }
    if (
      (await ask('Type CREATE to provision this administrator: ')) !== 'CREATE'
    ) {
      throw new AdminCommandError('Operation cancelled.')
    }
    const result = await prisma.account.createMany({
      data: [
        {
          username,
          passwordHash: await hashPassword(password),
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
  const warning =
    action === 'demote' ? 'Re-promotion requires a verified email. ' : ''
  if (
    (await ask(
      `${warning}Type ${confirmation} to change this account and revoke its sessions: `,
    )) !== confirmation
  ) {
    throw new AdminCommandError('Operation cancelled.')
  }
  const role = action === 'promote' ? 'ADMIN' : 'CUSTOMER'
  await prisma.$transaction(
    async (tx) => {
      // Serialize these rare operator writes so concurrent demotions cannot both pass the count.
      await tx.$executeRaw`LOCK TABLE "Account" IN SHARE ROW EXCLUSIVE MODE`
      const account = await tx.account.findUnique({ where: { username } })
      if (!account) throw new AdminCommandError('Account not found.')
      if (account.role === role)
        throw new AdminCommandError('Account already has this role.')
      if (role === 'ADMIN') {
        if (account.disabledAt)
          throw new AdminCommandError('Account is disabled.')
        if (
          !account.email ||
          !account.emailVerifiedAt ||
          !account.passwordHash
        ) {
          throw new AdminCommandError(
            'Promotion requires a verified email and a password.',
          )
        }
      } else {
        const remaining = await tx.account.count({
          where: {
            id: { not: account.id },
            role: 'ADMIN',
            disabledAt: null,
            OR: [{ email: null }, { emailVerifiedAt: { not: null } }],
            passwordHash: { not: null },
          },
        })
        if (remaining === 0)
          throw new AdminCommandError(
            'Cannot demote the last active administrator.',
          )
      }
      await tx.account.update({
        where: { id: account.id },
        data: { role, recoveryCodeHash: null, recoveryCodeUpdatedAt: null },
      })
      await tx.authSession.updateMany({
        where: { accountId: account.id, revokedAt: null },
        data: { revokedAt: new Date() },
      })
    },
    { isolationLevel: 'ReadCommitted' },
  )
}
