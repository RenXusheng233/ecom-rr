import type { NestApplicationOptions } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { AppModule } from './app.module'
import { getAdminOrigin } from './config/admin-origin'

export async function createStoreApp(options?: NestApplicationOptions) {
  const app = await NestFactory.create(AppModule, { ...options, rawBody: true })
  app.enableCors({ origin: [getAdminOrigin()] })
  return app
}
