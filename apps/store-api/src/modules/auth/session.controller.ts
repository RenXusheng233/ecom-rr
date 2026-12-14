import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Post,
  Req,
  Res,
} from '@nestjs/common'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { getAdminOrigin } from '../../config/admin-origin'
import { getStorefrontOrigin } from '../../config/storefront-origin'
import type { SessionScope } from '../../generated/prisma/client'
import { SessionService, type SessionContext } from './session.service'

const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]'])
const loopbackAddresses = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

function isLocalDevelopment(request: IncomingMessage, origin: URL) {
  const host = request.headers.host ?? ''
  return (
    process.env.NODE_ENV === 'development' &&
    loopbackHosts.has(origin.hostname) &&
    /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host) &&
    loopbackAddresses.has(request.socket.remoteAddress ?? '') &&
    !request.headers.forwarded &&
    !request.headers['x-forwarded-for'] &&
    !request.headers['x-forwarded-host']
  )
}

function readToken(cookie: string | undefined, name: string) {
  const matches = cookie
    ?.split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith(name + '='))
  if (matches?.length !== 1) return
  const token = matches[0]!.slice(name.length + 1)
  return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : undefined
}

abstract class SessionController {
  constructor(
    private readonly sessions: SessionService,
    private readonly scope: SessionScope,
  ) {}

  private get cookieName() {
    return this.scope === 'ADMIN' ? 'admin_session' : 'store_session'
  }

  private context(request: IncomingMessage): SessionContext {
    const expected =
      this.scope === 'ADMIN' ? getAdminOrigin() : getStorefrontOrigin()
    const origin = expected && URL.parse(expected)
    // Cookies are shared across ports. Require the exact trusted web origin even on login.
    if (
      !origin ||
      !['http:', 'https:'].includes(origin.protocol) ||
      request.headers.origin !== origin.origin
    ) {
      throw new ForbiddenException({ error: 'INVALID_ORIGIN' })
    }
    return {
      scope: this.scope,
      localDevelopment: isLocalDevelopment(request, origin),
      token: readToken(request.headers.cookie, this.cookieName),
    }
  }

  private setCookie(
    response: ServerResponse,
    context: SessionContext,
    token: string,
    maxAge: number,
  ) {
    const secure = context.localDevelopment ? '' : '; Secure'
    response.setHeader(
      'Set-Cookie',
      `${this.cookieName}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`,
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
    const context = this.context(req)
    const result = await this.sessions.login(
      context,
      body,
      req.socket.remoteAddress ?? 'unknown',
    )
    this.setCookie(res, context, result.token, result.maxAge)
    return result.session
  }

  @Get('me')
  @Header('Cache-Control', 'private, no-store')
  me(@Req() req: IncomingMessage) {
    return this.sessions.current(this.context(req))
  }

  @Post('logout')
  @HttpCode(204)
  @Header('Cache-Control', 'private, no-store')
  async logout(
    @Req() req: IncomingMessage,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    const context = this.context(req)
    await this.sessions.logout(context)
    this.setCookie(res, context, '', 0)
  }
}

@Controller('auth')
export class StorefrontSessionController extends SessionController {
  constructor(sessions: SessionService) {
    super(sessions, 'STOREFRONT')
  }
}

@Controller('admin/auth')
export class AdminSessionController extends SessionController {
  constructor(sessions: SessionService) {
    super(sessions, 'ADMIN')
  }
}
