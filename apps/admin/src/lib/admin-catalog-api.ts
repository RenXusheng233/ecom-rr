export const adminStoreApiUrl =
  process.env.NEXT_PUBLIC_STORE_API_PROXY === '1'
    ? '/api/store'
    : (
        process.env.NEXT_PUBLIC_ADMIN_CATALOG_URL || 'http://localhost:8004'
      ).replace(/\/+$/, '')

export class AdminRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export type AdminWrite =
  | { method: 'POST' | 'PUT'; body: object }
  | { method: 'DELETE'; body?: never }

export async function adminRequest(
  path: `/${string}`,
  options:
    | { signal?: AbortSignal; method?: never; body?: never }
    | AdminWrite = {},
) {
  const response = await fetch(adminStoreApiUrl + path, {
    method: options.method ?? 'GET',
    credentials: 'include',
    cache: 'no-store',
    redirect: 'error',
    signal: 'signal' in options ? options.signal : undefined,
    ...(options.body && {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(options.body),
    }),
  })
  if (!response.ok) {
    const result = await response.json().catch(() => null)
    const message = result?.issues?.[0]?.message ?? result?.error
    throw new AdminRequestError(
      response.status,
      response.status === 401
        ? 'Please sign in again.'
        : typeof message === 'string' && response.status < 500
          ? message
          : 'Store API request failed.',
    )
  }
  return response
}
