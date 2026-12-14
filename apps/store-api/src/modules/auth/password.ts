import { argon2, randomBytes, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const derive = promisify(argon2)
const options = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 }
const prefix = `$argon2id$v=19$m=${options.memory},t=${options.passes},p=${options.parallelism}$`

function encode(bytes: Buffer) {
  return bytes.toString('base64').replace(/=+$/, '')
}

export async function hashPassword(password: string) {
  const nonce = randomBytes(16)
  const hash = await derive('argon2id', {
    ...options,
    nonce,
    message: password,
  })
  return prefix + encode(nonce) + '$' + encode(hash)
}

export async function verifyPassword(password: string, stored: string | null) {
  // Only accept the parameter set we issued. Never allocate based on a stored cost.
  if (!stored?.startsWith(prefix)) return false
  const parts = stored.slice(prefix.length).split('$')
  const [salt, digest] = parts
  if (parts.length !== 2 || salt?.length !== 22 || digest?.length !== 43)
    return false
  const nonce = Buffer.from(salt, 'base64')
  const expected = Buffer.from(digest, 'base64')
  if (encode(nonce) !== salt || encode(expected) !== digest) return false
  const actual = await derive('argon2id', {
    ...options,
    nonce,
    message: password,
  })
  return timingSafeEqual(actual, expected)
}
