import type { NestApplicationOptions } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { AppModule } from './app.module'
import { getAdminOrigin } from './config/admin-origin'
import { getStorefrontOrigin } from './config/storefront-origin'

export async function createStoreApp(options?: NestApplicationOptions) {
  const app = await NestFactory.create(AppModule, { ...options, rawBody: true })
  app.enableCors(
    (
      request: { url: string },
      done: (
        error: null,
        options: { origin: string[]; credentials: boolean },
      ) => void,
    ) => {
      const storefront = /^\/(?:sessions|user-orders|auth)(?:[/?]|$)/.test(
        request.url,
      )
      // Admin writes share the public catalog paths, and order history uses /orders.
      const admin = /^\/(?:admin|orders|categories|products)(?:[/?]|$)/.test(
        request.url,
      )
      const origin = storefront ? getStorefrontOrigin() : getAdminOrigin()
      done(null, {
        origin: origin ? [origin] : [],
        credentials: storefront || admin,
      })
    },
  )
  return app
}
