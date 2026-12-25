import type { IncomingMessage, ServerResponse } from 'node:http'
import { createStoreApp } from '../create-store-app'

async function initialize() {
  const app = await createStoreApp({ abortOnError: false })
  try {
    await app.init()
  } catch (error) {
    await app.close().catch(() => undefined)
    throw error
  }
  return app.getHttpAdapter().getInstance()
}

let ready: ReturnType<typeof initialize> | undefined

export default async function store(
  request: IncomingMessage,
  response: ServerResponse,
) {
  // Without system environment variables this entry point has no local poller.
  if (process.env.VERCEL !== '1') {
    response.writeHead(503).end()
    return
  }
  ready ??= initialize().catch((error) => {
    ready = undefined
    throw error
  })
  const handle = await ready
  return handle(request, response)
}
