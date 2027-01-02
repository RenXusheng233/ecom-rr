import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common'
import { RateLimitStore } from './rate-limit-store'

@Injectable()
export class LoginLimiter {
  protected readonly errorCode: string = 'LOGIN_RATE_LIMITED'
  private pending = 0

  constructor(private readonly store: RateLimitStore) {}

  private rateLimited(): never {
    throw new HttpException(
      { error: this.errorCode },
      HttpStatus.TOO_MANY_REQUESTS,
    )
  }

  private async reserve(kind: 'ip' | 'username', value: string) {
    const key = this.store.key(this.errorCode + ':' + kind, value)
    const window = await this.store.consume(key, kind).catch(() => {
      throw new ServiceUnavailableException({ error: 'AUTH_UNAVAILABLE' })
    })
    if (!window) this.rateLimited()
    return { key, expiresAt: window.expiresAt }
  }

  async checkIp(ip: string) {
    await this.reserve('ip', ip)
  }

  async run<T>(username: string, login: () => Promise<T>) {
    if (this.pending >= 4) this.rateLimited()
    this.pending++
    try {
      const { key, expiresAt } = await this.reserve('username', username)
      let success = false
      try {
        const result = await login()
        success = true
        return result
      } finally {
        // A committed password or recovery-code change must still reach its caller.
        // If settlement fails, the reservation stays charged until the window ends.
        await this.store.finish(key, expiresAt, success).catch(() => {
          Logger.warn(
            'Credential check reservation will expire without settlement',
            'LoginLimiter',
          )
        })
      }
    } finally {
      this.pending--
    }
  }
}

// Public resets have their own allowance and local hashing concurrency limit.
@Injectable()
export class RecoveryLimiter extends LoginLimiter {
  protected override readonly errorCode = 'RECOVERY_RATE_LIMITED'
}
