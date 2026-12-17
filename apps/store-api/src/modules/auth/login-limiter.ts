import { HttpException, HttpStatus } from '@nestjs/common'

export class LoginLimiter {
  private readonly requests = new Map<string, number>()
  private readonly users = new Map<
    string,
    { failures: number; pending: number }
  >()
  private resetAt = 0
  private pending = 0

  constructor(private readonly errorCode = 'LOGIN_RATE_LIMITED') {}

  private rateLimited(): never {
    throw new HttpException(
      { error: this.errorCode },
      HttpStatus.TOO_MANY_REQUESTS,
    )
  }

  checkIp(ip: string) {
    const now = Date.now()
    if (now >= this.resetAt) {
      this.requests.clear()
      this.users.clear()
      this.resetAt = now + 60_000
    }
    const count = this.requests.get(ip) ?? 0
    if (count >= 30 || (!count && this.requests.size >= 10_000))
      this.rateLimited()
    this.requests.set(ip, count + 1)
  }

  async run<T>(username: string, login: () => Promise<T>) {
    if (this.pending >= 4) this.rateLimited()
    let user = this.users.get(username)
    if (!user) {
      if (this.users.size >= 10_000) this.rateLimited()
      user = { failures: 0, pending: 0 }
      this.users.set(username, user)
    }
    if (user.failures + user.pending >= 5) this.rateLimited()
    user.pending++
    this.pending++
    try {
      const result = await login()
      // A success clears completed failures without cancelling other in-flight checks.
      user.failures = 0
      return result
    } catch (error) {
      user.failures++
      throw error
    } finally {
      user.pending--
      this.pending--
    }
  }
}
