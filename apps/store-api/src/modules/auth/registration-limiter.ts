import {
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
} from '@nestjs/common'

const minute = 60_000
const hour = 60 * minute

type Registrations = {
  attempts: number[]
  created: number[]
  pending: number
}

function rateLimited(): never {
  throw new HttpException(
    { error: 'REGISTRATION_RATE_LIMITED' },
    HttpStatus.TOO_MANY_REQUESTS,
  )
}

export class RegistrationLimiter {
  private readonly clients = new Map<string, Registrations>()
  private nextCleanup = 0
  private inFlight = 0

  async run<T>(ip: string, createAccount: () => Promise<T>) {
    const now = Date.now()
    if (now >= this.nextCleanup) {
      for (const [key, client] of this.clients) {
        if (
          !client.pending &&
          !client.attempts.some((time) => time > now - minute) &&
          !client.created.some((time) => time > now - hour)
        )
          this.clients.delete(key)
      }
      this.nextCleanup = now + minute
    }

    if (this.inFlight >= 4) {
      throw new ServiceUnavailableException({ error: 'REGISTRATION_BUSY' })
    }
    let client = this.clients.get(ip)
    if (!client) {
      if (this.clients.size >= 10_000) rateLimited()
      client = { attempts: [], created: [], pending: 0 }
      this.clients.set(ip, client)
    }
    client.attempts = client.attempts.filter((time) => time > now - minute)
    client.created = client.created.filter((time) => time > now - hour)
    if (
      client.attempts.length >= 5 ||
      client.created.length + client.pending >= 10
    )
      rateLimited()
    // Reserve capacity before hashing so concurrent requests cannot claim the same slot.
    client.attempts.push(now)
    client.pending++
    this.inFlight++
    try {
      const result = await createAccount()
      client.created.push(Date.now())
      return result
    } finally {
      client.pending--
      this.inFlight--
    }
  }
}
