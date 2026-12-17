import {
  Body,
  Controller,
  UseGuards,
  Get,
  Header,
  HttpCode,
  Post,
  Req,
  Res,
} from '@nestjs/common'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { sessionContext, sessionCookieName } from './session-http'
import {
  LocalAdminGuard,
  type LocalSessionRequest,
} from './local-session.guard'
import { StorefrontSessionGuard } from './storefront-session.guard'
import type { SessionScope } from '../../generated/prisma/client'
import { SessionService, type SessionContext } from './session.service'

abstract class SessionController {
  constructor(
    private readonly sessions: SessionService,
    private readonly scope: SessionScope,
  ) {}

  private setCookie(
    response: ServerResponse,
    context: SessionContext,
    token: string,
    maxAge: number,
  ) {
    const secure = context.localDevelopment ? '' : '; Secure'
    response.setHeader(
      'Set-Cookie',
      `${sessionCookieName(this.scope)}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`,
    )
  }

  @Post('login')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async login(
    @Req() req: IncomingMessage,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    const context = sessionContext(req, this.scope)
    const result = await this.sessions.login(
      context,
      body,
      req.socket.remoteAddress ?? 'unknown',
    )
    this.setCookie(res, context, result.token, result.maxAge)
    return result.session
  }

  @Post('change-password')
  @HttpCode(204)
  @Header('Cache-Control', 'private, no-store')
  async changePassword(
    @Req() req: IncomingMessage,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    const context = sessionContext(req, this.scope)
    await this.sessions.changePassword(
      context,
      body,
      req.socket.remoteAddress ?? 'unknown',
    )
    this.setCookie(res, context, '', 0)
  }

  @Post('logout')
  @HttpCode(204)
  @Header('Cache-Control', 'private, no-store')
  async logout(
    @Req() req: IncomingMessage,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    const context = sessionContext(req, this.scope)
    await this.sessions.logout(context)
    this.setCookie(res, context, '', 0)
  }
}

@Controller('auth')
export class StorefrontSessionController extends SessionController {
  constructor(sessions: SessionService) {
    super(sessions, 'STOREFRONT')
  }

  @Get('me')
  @UseGuards(StorefrontSessionGuard)
  @Header('Cache-Control', 'private, no-store')
  me(@Req() request: LocalSessionRequest) {
    return request.localSession
  }
}

@Controller('admin/auth')
export class AdminSessionController extends SessionController {
  constructor(sessions: SessionService) {
    super(sessions, 'ADMIN')
  }

  @Get('me')
  @UseGuards(LocalAdminGuard)
  @Header('Cache-Control', 'private, no-store')
  me(@Req() request: LocalSessionRequest) {
    return request.localSession
  }
}
