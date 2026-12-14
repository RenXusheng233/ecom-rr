import { Module } from '@nestjs/common'
import { DatabaseModule } from '../../database/database.module'
import { ClerkSessionService } from './clerk-session.service'
import { RegistrationController } from './registration.controller'
import { StorefrontSessionGuard } from './storefront-session.guard'

@Module({
  imports: [DatabaseModule],
  controllers: [RegistrationController],
  providers: [ClerkSessionService, StorefrontSessionGuard],
  exports: [ClerkSessionService, StorefrontSessionGuard],
})
export class StoreAuthModule {}
