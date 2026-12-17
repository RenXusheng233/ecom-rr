import { Module } from '@nestjs/common'
import { DatabaseModule } from '../../database/database.module'
import { AdminAccountsController } from './admin-accounts.controller'
import { LocalAdminGuard } from './local-session.guard'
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
    AdminAccountsController,
  ],
  providers: [
    LocalAdminGuard,
    StorefrontSessionGuard,
    LoginLimiter,
    SessionService,
    RecoveryService,
  ],
  exports: [LocalAdminGuard, StorefrontSessionGuard, SessionService],
})
export class StoreAuthModule {}
