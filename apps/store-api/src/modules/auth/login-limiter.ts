import { HttpException, HttpStatus } from '@nestjs/common'

// Per-process limits for a single Store API instance. Count requests before hashing.
export class LoginLimiter {
  private readonly attempts = new Map<string, number>()
  private resetAt = 0
  private pending = 0

  async run<T>(email: string, ip: string, login: () => Promise<T>) {
    const now = Date.now()
    if (now >= this.resetAt) {
      this.attempts.clear()
      this.resetAt = now + 60_000
    }
    const byIp = this.attempts.get(ip) ?? 0
    const byEmail = this.attempts.get(email) ?? 0
    if (
      byIp >= 30 ||
      byEmail >= 5 ||
      this.pending >= 4 ||
      this.attempts.size >= 10000
    ) {
      throw new HttpException(
        { error: 'LOGIN_RATE_LIMITED' },
        HttpStatus.TOO_MANY_REQUESTS,
      )
    }
    this.attempts.set(ip, byIp + 1)
    this.attempts.set(email, byEmail + 1)
    this.pending++
    try {
      const result = await login()
      this.attempts.delete(email)
      return result
    } finally {
      this.pending--
    }
  }
}
