import { authApi, AuthError, type StorefrontSession } from './auth-api'

export type AuthState =
  | { status: 'loading' | 'anonymous' | 'unavailable'; session: null }
  | { status: 'authenticated'; session: StorefrontSession }

export function createAuthSession(publish: (state: AuthState) => void) {
  let reading: AbortController | undefined
  let writing = false

  function setSession(session: StorefrontSession | null) {
    publish(
      session
        ? { status: 'authenticated', session }
        : { status: 'anonymous', session: null },
    )
  }

  function cancelRefresh() {
    reading?.abort()
    reading = undefined
  }

  async function refresh() {
    if (writing) return
    cancelRefresh()
    const request = new AbortController()
    reading = request
    try {
      const session = await authApi.current(request.signal)
      if (!request.signal.aborted) setSession(session)
    } catch {
      if (!request.signal.aborted)
        publish({ status: 'unavailable', session: null })
    } finally {
      if (reading === request) reading = undefined
    }
  }

  // Serialize changes to the browser cookie. An older /me must never undo a later change.
  async function update<T>(
    action: () => Promise<T>,
    result?: (value: T) => StorefrontSession | null,
  ) {
    if (writing) throw new AuthError('AUTH_BUSY')
    writing = true
    let recheck = Boolean(reading)
    cancelRefresh()
    try {
      const value = await action()
      if (result) {
        setSession(result(value))
        recheck = false
      } else {
        recheck = true
      }
      return value
    } catch (error) {
      if (error instanceof AuthError && error.code === 'INVALID_SESSION') {
        setSession(null)
        recheck = false
      } else if (
        !(error instanceof AuthError) ||
        error.status >= 500 ||
        error.code === 'INVALID_RESPONSE'
      )
        recheck = true
      throw error
    } finally {
      writing = false
      if (recheck) void refresh()
    }
  }

  const actions: Omit<typeof authApi, 'current'> = {
    register: authApi.register,
    login: (input) =>
      update(
        () => authApi.login(input),
        (session) => session,
      ),
    logout: () => update(authApi.logout, () => null),
    changePassword: (input) =>
      update(
        () => authApi.changePassword(input),
        () => null,
      ),
    regenerateRecoveryCode: (input) =>
      update(() => authApi.regenerateRecoveryCode(input)),
    resetPassword: (input) => update(() => authApi.resetPassword(input)),
  }

  return { ...actions, refresh, cancelRefresh }
}
