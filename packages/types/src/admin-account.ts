import { z } from 'zod'

export type AdminAccount = {
  id: string
  username: string
  role: 'CUSTOMER' | 'ADMIN'
  createdAt: string
  disabledAt: string | null
}

export type AdminAccountPage = {
  items: AdminAccount[]
  total: number
  pageSize: number
}

const positiveInteger = z
  .string()
  .regex(/^[1-9]\d{0,6}$/)
  .transform(Number)

export const accountListQuery = z.strictObject({
  search: z
    .string()
    .trim()
    .max(30)
    .regex(/^[a-zA-Z0-9_-]*$/)
    .toLowerCase()
    .default(''),
  page: positiveInteger.default(1),
  pageSize: positiveInteger.pipe(z.number().max(50)).default(10),
})

export const accountStatusInput = z.strictObject({ disabled: z.boolean() })
