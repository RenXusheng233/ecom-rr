import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  NotFoundException,
  Param,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common'
import {
  accountListQuery,
  accountStatusInput,
  type AdminAccount,
  type AdminAccountPage,
} from '@repo/types/admin-account'
import { PrismaService } from '../../database/prisma.service'
import type { Account, Prisma } from '../../generated/prisma/client'
import { LocalAdminGuard } from './local-session.guard'

const fields = {
  id: true,
  username: true,
  role: true,
  createdAt: true,
  disabledAt: true,
} as const

function serialize(
  account: Prisma.AccountGetPayload<{ select: typeof fields }>,
): AdminAccount {
  return {
    ...account,
    createdAt: account.createdAt.toISOString(),
    disabledAt: account.disabledAt?.toISOString() ?? null,
  }
}

@Controller('admin/accounts')
@UseGuards(LocalAdminGuard)
export class AdminAccountsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(@Query() query: unknown): Promise<AdminAccountPage> {
    const parsed = accountListQuery.safeParse(query)
    if (!parsed.success)
      throw new BadRequestException({
        error: 'Invalid account search or pagination.',
      })
    const { search, page, pageSize } = parsed.data
    // Usernames are canonical lowercase. Escape the SQL LIKE wildcard in literal names.
    const where = search
      ? { username: { contains: search.replaceAll('_', '\\_') } }
      : {}
    const [items, total] = await this.prisma.$transaction(
      [
        this.prisma.account.findMany({
          where,
          select: fields,
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        this.prisma.account.count({ where }),
      ],
      { isolationLevel: 'RepeatableRead' },
    )
    return { items: items.map(serialize), total, pageSize }
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  async detail(@Param('id') id: string): Promise<AdminAccount> {
    const account = await this.prisma.account.findUnique({
      where: { id },
      select: fields,
    })
    if (!account) throw new NotFoundException({ error: 'Account not found.' })
    return serialize(account)
  }

  @Put(':id/status')
  @Header('Cache-Control', 'private, no-store')
  async setStatus(
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<AdminAccount> {
    const parsed = accountStatusInput.safeParse(body)
    if (!parsed.success)
      throw new BadRequestException({ error: 'Invalid account status.' })
    const { disabled } = parsed.data
    return this.prisma.$transaction(async (tx) => {
      // Lock the account before sessions, in the same order as login and password changes.
      const [account] = await tx.$queryRaw<
        Pick<Account, 'role' | 'disabledAt'>[]
      >`
        SELECT "role", "disabledAt" FROM "Account" WHERE id = ${id} FOR UPDATE
      `
      if (!account) throw new NotFoundException({ error: 'Account not found.' })
      if (account.role !== 'CUSTOMER') {
        throw new ForbiddenException({
          error: 'Administrator accounts cannot be changed here.',
        })
      }
      const now = new Date()
      const updated = await tx.account.update({
        where: { id },
        data: { disabledAt: disabled ? (account.disabledAt ?? now) : null },
        select: fields,
      })
      if (disabled) {
        await tx.authSession.updateMany({
          where: { accountId: id, revokedAt: null },
          data: { revokedAt: now },
        })
      }
      return serialize(updated)
    })
  }
}
