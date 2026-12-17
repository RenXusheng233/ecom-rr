// The cookie authenticates the customer. The public session ID detects stale tabs.
export function commerceOptions(sessionId: string) {
  return {
    credentials: 'include',
    cache: 'no-store',
    redirect: 'error',
    headers: { 'X-Store-Session-Id': sessionId },
  } as const
}
