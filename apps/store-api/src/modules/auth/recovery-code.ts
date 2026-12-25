import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

function digest(code: string) {
  const canonical = code.replaceAll('-', '').toUpperCase()
  return createHash('sha256').update(canonical).digest()
}

export function issueRecoveryCode() {
  const canonical = randomBytes(16).toString('hex').toUpperCase()
  return {
    recoveryCode: canonical.match(/.{4}/g)!.join('-'),
    data: {
      recoveryCodeHash: digest(canonical),
      recoveryCodeUpdatedAt: new Date(),
    },
  }
}

export function matchesRecoveryCode(code: string, stored: Uint8Array | null) {
  return stored?.length === 32 && timingSafeEqual(digest(code), stored)
}
