import { Module } from '@nestjs/common'
import { DatabaseModule } from '../../database/database.module'
import { ClerkSessionService } from './clerk-session.service'
import { LoginLimiter } from './login-limiter'
import { RecoveryController } from './recovery.controller'
import { RecoveryService } from './recovery.service'
import { RegistrationController } from './registration.controller'
import {
  AdminSessionController,
  StorefrontSessionController,
} from './session.controller'
import { SessionService } from './session.service'
import { StorefrontSessionGuard } from './storefront-session.guard'

@Module({
  imports: [DatabaseModule],
  controllers: [
    RegistrationController,
    RecoveryController,
    StorefrontSessionController,
    AdminSessionController,
  ],
  providers: [
    ClerkSessionService,
    StorefrontSessionGuard,
    LoginLimiter,
    SessionService,
    RecoveryService,
  ],
  exports: [ClerkSessionService, StorefrontSessionGuard, SessionService],
})
export class StoreAuthModule {}
