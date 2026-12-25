import {
  passwordChangeSchema,
  passwordResetSchema,
  regenerateRecoveryCodeSchema,
  registrationSchema,
} from '@repo/types/registration'
import { z } from 'zod'
import { storeApiUrl } from './catalog-api'

const sessionSchema = z.object({
  sessionId: z.string().min(1),
  account: z.object({
    id: z.string().min(1),
    username: z.string().min(1),
    role: z.enum(['CUSTOMER', 'ADMIN']),
  }),
})
const issuedCode = z.object({
  recoveryCode: z.string().regex(/^(?:[A-F0-9]{4}-){7}[A-F0-9]{4}$/),
})

export type StorefrontSession = z.infer<typeof sessionSchema>
type Credentials = z.infer<typeof registrationSchema>

export class AuthError extends Error {
  constructor(
    readonly code: string,
    readonly status = 0,
  ) {
    super(code)
    this.name = 'AuthError'
  }
}

function validate<T>(
  schema: z.ZodType<T>,
  value: unknown,
  code = 'INVALID_INPUT',
) {
  const result = schema.safeParse(value)
  if (!result.success) throw new AuthError(code)
  return result.data
}

async function request(
  path: string,
  body?: object,
  expectedStatus = 200,
  signal?: AbortSignal,
) {
  const response = await fetch(`${storeApiUrl}/auth/${path}`, {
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
  const data: unknown =
    response.status === 204 ? null : await response.json().catch(() => null)
  if (!response.ok) {
    const error = z
      .object({ error: z.string().regex(/^[A-Z_]{1,64}$/) })
      .safeParse(data)
    throw new AuthError(
      error.success ? error.data.error : 'AUTH_REQUEST_FAILED',
      response.status,
    )
  }
  if (response.status !== expectedStatus)
    throw new AuthError('INVALID_RESPONSE')
  return data
}

export const authApi = {
  async current(signal?: AbortSignal) {
    try {
      return validate(
        sessionSchema,
        await request('me', undefined, 200, signal),
        'INVALID_RESPONSE',
      )
    } catch (error) {
      if (error instanceof AuthError && error.status === 401) return null
      throw error
    }
  },
  async login(input: Credentials) {
    const data = await request('login', validate(registrationSchema, input))
    return validate(sessionSchema, data, 'INVALID_RESPONSE')
  },
  async logout() {
    await request('logout', {}, 204)
  },
  async register(input: Credentials) {
    const data = await request(
      'register',
      validate(registrationSchema, input),
      202,
    )
    return validate(issuedCode, data, 'INVALID_RESPONSE')
  },
  async changePassword(input: z.infer<typeof passwordChangeSchema>) {
    await request('change-password', validate(passwordChangeSchema, input), 204)
  },
  async regenerateRecoveryCode(
    input: z.infer<typeof regenerateRecoveryCodeSchema>,
  ) {
    const data = await request(
      'recovery-code/regenerate',
      validate(regenerateRecoveryCodeSchema, input),
    )
    return validate(issuedCode, data, 'INVALID_RESPONSE')
  },
  async resetPassword(input: z.infer<typeof passwordResetSchema>) {
    const data = await request(
      'reset-password',
      validate(passwordResetSchema, input),
    )
    return validate(issuedCode, data, 'INVALID_RESPONSE')
  },
}

export function storefrontReturnPath(path?: string | null) {
  if (!path) return '/'
  if (['/cart', '/orders', '/account', '/products'].includes(path)) return path
  if (
    /^\/cart\?buy=[1-9]\d*&size=[a-zA-Z0-9]+&color=[a-zA-Z0-9]+&quantity=[1-9]\d*$/.test(
      path,
    )
  )
    return path
  return /^\/return\?session_id=cs_[a-zA-Z0-9_]+$/.test(path) ? path : '/'
}

export function accountPath(
  page: 'sign-in' | 'sign-up' | 'forgot-password',
  destination?: string | null,
) {
  const path = '/account/' + page
  return destination
    ? path +
        '?redirect_url=' +
        encodeURIComponent(storefrontReturnPath(destination))
    : path
}
