import { Module } from '@nestjs/common'
import { ClerkSessionService } from './clerk-session.service'
import { StorefrontSessionGuard } from './storefront-session.guard'

@Module({
  providers: [ClerkSessionService, StorefrontSessionGuard],
  exports: [ClerkSessionService, StorefrontSessionGuard],
})
export class StoreAuthModule {}
