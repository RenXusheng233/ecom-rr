import {
  passwordChangeSchema,
  registrationSchema,
} from '@repo/types/registration'
import { z } from 'zod'
import { adminStoreApiUrl } from './admin-catalog-api'

const sessionSchema = z.object({
  sessionId: z.string().min(1),
  account: z.object({
    id: z.string().min(1),
    username: z.string().min(1),
    role: z.literal('ADMIN'),
  }),
})

export type AdminSession = z.infer<typeof sessionSchema>

export class AdminAuthError extends Error {
  constructor(
    readonly code: string,
    readonly status = 0,
  ) {
    super(code)
  }
}

async function request(path: string, body?: object, signal?: AbortSignal) {
  const response = await fetch(`${adminStoreApiUrl}/admin/auth/${path}`, {
    method: body ? 'POST' : 'GET',
    credentials: 'include',
    cache: 'no-store',
    redirect: 'error',
    signal,
    ...(body && {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new AdminAuthError(data?.error ?? 'REQUEST_FAILED', response.status)
  }
  return response
}

async function readSession(response: Response) {
  const result = sessionSchema.safeParse(
    await response.json().catch(() => null),
  )
  if (response.status !== 200 || !result.success)
    throw new AdminAuthError('INVALID_RESPONSE')
  return result.data
}

export const adminAuth = {
  async current(signal?: AbortSignal) {
    try {
      return await readSession(await request('me', undefined, signal))
    } catch (error) {
      if (error instanceof AdminAuthError && error.status === 401) return null
      throw error
    }
  },
  async login(input: z.infer<typeof registrationSchema>) {
    const parsed = registrationSchema.safeParse(input)
    if (!parsed.success) throw new AdminAuthError('INVALID_CREDENTIALS')
    return readSession(await request('login', parsed.data))
  },
  async logout() {
    const response = await request('logout', {})
    if (response.status !== 204) throw new AdminAuthError('INVALID_RESPONSE')
  },
  async changePassword(input: z.infer<typeof passwordChangeSchema>) {
    const parsed = passwordChangeSchema.safeParse(input)
    if (!parsed.success) throw new AdminAuthError('INVALID_PASSWORD_CHANGE')
    const response = await request('change-password', parsed.data)
    if (response.status !== 204) throw new AdminAuthError('INVALID_RESPONSE')
  },
}
