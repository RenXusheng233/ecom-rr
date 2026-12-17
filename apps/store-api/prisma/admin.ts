import 'dotenv/config'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { PrismaService } from '../src/database/prisma.service'
import { AdminCommandError, runAdminCommand } from './admin-accounts'

async function main() {
  const [action, ...extra] = process.argv.slice(2)
  if (
    !process.stdin.isTTY ||
    !process.stdout.isTTY ||
    !action ||
    extra.length
  ) {
    throw new AdminCommandError(
      'Use an interactive terminal without additional arguments.',
    )
  }
  const prisma = new PrismaService()
  let hidden = false
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!hidden) process.stdout.write(chunk)
      done()
    },
  })
  const terminal = createInterface({
    input: process.stdin,
    output,
    terminal: true,
    historySize: 0,
  })
  const cancel = new AbortController()
  terminal.on('SIGINT', () => cancel.abort())
  terminal.on('close', () => cancel.abort())
  try {
    await runAdminCommand(prisma, action, async (prompt, secret = false) => {
      hidden = secret
      if (secret) process.stdout.write(prompt)
      try {
        return await terminal.question(secret ? '' : prompt, {
          signal: cancel.signal,
        })
      } finally {
        hidden = false
        if (secret) process.stdout.write('\n')
      }
    })
    console.log('Administrator command completed.')
  } finally {
    terminal.close()
    await prisma.$disconnect()
  }
}

void main().catch((error: unknown) => {
  console.error(
    error instanceof AdminCommandError
      ? error.message
      : 'Administrator command failed or was interrupted. Check the account before retrying.',
  )
  process.exitCode = 1
})
