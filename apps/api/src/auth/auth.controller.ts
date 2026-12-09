import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type { AuthUser } from '@vanguard/shared';

import { AuthService, type LoginDto } from './auth.service';
import { CurrentUser, Public } from '../common/decorators';

const ACCESS_COOKIE = 'vanguard_at';
const REFRESH_COOKIE = 'vanguard_rt';
const ACCESS_TTL_MS = 15 * 60 * 1000;
const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService,
  ) {}

  private cookieOpts(maxAge: number) {
    return {
      httpOnly: true,
      secure: this.config.get<string>('COOKIE_SECURE', 'false') === 'true',
      sameSite: 'lax' as const,
      path: '/',
      maxAge,
    };
  }

  private setAuthCookies(res: Response, accessToken: string, refreshToken: string): void {
    res.cookie(ACCESS_COOKIE, accessToken, this.cookieOpts(ACCESS_TTL_MS));
    res.cookie(REFRESH_COOKIE, refreshToken, this.cookieOpts(REFRESH_TTL_MS));
  }

  private clearAuthCookies(res: Response): void {
    res.clearCookie(ACCESS_COOKIE, { path: '/' });
    res.clearCookie(REFRESH_COOKIE, { path: '/' });
  }

  @Public()
  @Post('login')
  @Throttle({ default: { limit: 5, ttl: 60_000 } }) // 5 attempts/min per IP
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.auth.login(dto, req);
    this.setAuthCookies(res, result.accessToken, result.refreshToken);
    return { user: result.user };
  }

  @Public()
  @Post('refresh')
  async refresh(
    @Body() body: { refreshToken?: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const token = body?.refreshToken ?? this.readCookie(req, REFRESH_COOKIE);
    if (!token) {
      throw new UnauthorizedException('Refresh token required');
    }
    const result = await this.auth.refresh(token, req);
    this.setAuthCookies(res, result.accessToken, result.refreshToken);
    return { user: result.user };
  }

  @Public()
  @Post('logout')
  async logout(
    @Body() body: { refreshToken?: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @CurrentUser() user?: AuthUser,
  ) {
    const token = body?.refreshToken ?? this.readCookie(req, REFRESH_COOKIE);
    await this.auth.logout(token, user);
    this.clearAuthCookies(res);
    return { success: true };
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return { user };
  }

  private readCookie(req: Request, name: string): string | undefined {
    const cookie = req.headers.cookie;
    if (!cookie) {
      return undefined;
    }
    for (const part of cookie.split(';')) {
      const [k, ...rest] = part.trim().split('=');
      if (k === name) {
        return decodeURIComponent(rest.join('='));
      }
    }
    return undefined;
  }
}
