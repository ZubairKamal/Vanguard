import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import { IS_PUBLIC_KEY } from '../decorators';

/**
 * Company scoping guard. Every request is implicitly scoped to
 * req.user.companyId (set by JwtAuthGuard). When a route targets an
 * explicit company — `:companyId` param or `x-company-id` header — it must
 * match the caller's company or the request is denied.
 * Entity-level scoping (e.g. /companies/:id) is enforced in services/repositories.
 */
@Injectable()
export class CompanyScopeGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const req = context.switchToHttp().getRequest<Request>();
    const user = req.user;
    if (!user) {
      throw new ForbiddenException('Company scope required');
    }

    const requested = this.requestedCompanyId(req);
    if (requested === null) {
      return true; // no explicit target — implicit scope is user.companyId
    }
    if (requested !== user.companyId) {
      throw new ForbiddenException('Cross-company access denied');
    }
    return true;
  }

  private requestedCompanyId(req: Request): number | null {
    const raw = req.params?.companyId ?? req.headers?.['x-company-id'];
    if (raw === undefined || raw === null || raw === '') {
      return null;
    }
    const n = Number(raw);
    return Number.isInteger(n) ? n : Number.NaN;
  }
}
