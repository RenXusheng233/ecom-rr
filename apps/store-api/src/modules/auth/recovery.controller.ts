import {
  Body,
  Controller,
  Header,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common'
import type { IncomingMessage } from 'node:http'
import { type LocalSessionRequest } from './local-session.guard'
import { StorefrontSessionGuard } from './storefront-session.guard'
import { RecoveryService } from './recovery.service'
import { sessionContext } from './session-http'

@Controller('auth')
export class RecoveryController {
  constructor(private readonly recovery: RecoveryService) {}

  @Post('recovery-code/regenerate')
  @UseGuards(StorefrontSessionGuard)
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  regenerate(@Req() req: LocalSessionRequest, @Body() body: unknown) {
    const { account, sessionId } = req.localSession
    return this.recovery.regenerate(
      account.id,
      sessionId,
      body,
      req.socket.remoteAddress ?? 'unknown',
    )
  }

  @Post('reset-password')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  reset(@Req() req: IncomingMessage, @Body() body: unknown) {
    sessionContext(req, 'STOREFRONT')
    return this.recovery.reset(body, req.socket.remoteAddress ?? 'unknown')
  }
}
