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
      const authRoute = /^\/(?:admin\/)?auth\//.test(request.url)
      const origin = /^\/(?:sessions|user-orders|auth)(?:[/?]|$)/.test(
        request.url,
      )
        ? getStorefrontOrigin()
        : getAdminOrigin()
      done(null, { origin: origin ? [origin] : [], credentials: authRoute })
    },
  )
  return app
}
