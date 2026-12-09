import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import { IS_PUBLIC_KEY, type AuthPrincipal } from '../decorators';
import { AuthStore } from '../../auth/auth.store';
import { TokenService } from '../../auth/token.service';

const ACCESS_COOKIE = 'vanguard_at';

/**
 * Global auth guard. Public routes ( @Public() ) pass through; everything
 * else requires a valid access token in the httpOnly cookie or Bearer header.
 * The user is re-loaded from the DB on every request — disabled, discarded
 * or locked accounts lose access immediately (fail closed).
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly store: AuthStore,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const req = context.switchToHttp().getRequest<Request>();
    const token = this.extractToken(req);
    if (!token) {
      throw new UnauthorizedException('Authentication required');
    }

    let payload;
    try {
      payload = await this.tokens.verifyAccess(token);
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }

    let user;
    try {
      user = await this.store.findUserById(payload.sub);
    } catch {
      throw new UnauthorizedException('Authentication failed');
    }
    if (
      !user ||
      user.status_id === 40 ||
      (user.locked_until !== null && user.locked_until > new Date())
    ) {
      throw new UnauthorizedException('Account unavailable');
    }

    const principal: AuthPrincipal = {
      id: user.id,
      username: user.username ?? '',
      name: user.name,
      companyId: user.company_id,
      userTypeId: user.user_type_id,
    };
    req.user = principal;
    return true;
  }

  private extractToken(req: Request): string | null {
    const header = req.headers.authorization;
    if (header?.startsWith('Bearer ')) {
      return header.slice(7);
    }
    const cookie = req.headers.cookie;
    if (cookie) {
      for (const part of cookie.split(';')) {
        const [name, ...rest] = part.trim().split('=');
        if (name === ACCESS_COOKIE) {
          return decodeURIComponent(rest.join('='));
        }
      }
    }
    return null;
  }
}
