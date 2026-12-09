import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { mergeMap, type Observable } from 'rxjs';

import { AUDIT_META_KEY, IS_PUBLIC_KEY, type AuditMeta } from '../decorators';
import { AuditService } from '../audit.service';

const METHOD_TO_OPERATION: Record<string, number> = {
  POST: 2, // operations.id Add
  PUT: 3, // Edit
  PATCH: 3, // Edit
  DELETE: 4, // Delete
};
const OBJECT_API = 999; // objects.id 'API Operations' (migration 0006)

/**
 * Writes an envelope audit row (who/when/object/operation/entity) for every
 * successful mutating request. @AuditMeta(objectId, operationId) overrides the
 * defaults. Entity-level before/after detail is written by services inside
 * their transaction via AuditService.record.
 * Audit failures are logged, never fatal to the response.
 */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger(AuditInterceptor.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly audit: AuditService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<Request>();
    const user = req.user;
    const method = req.method.toUpperCase();

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic || !user || !(method in METHOD_TO_OPERATION)) {
      return next.handle();
    }

    const meta = this.reflector.getAllAndOverride<AuditMeta | undefined>(AUDIT_META_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    return next.handle().pipe(
      mergeMap(async (data) => {
        try {
          await this.audit.record({
            userId: user.id,
            companyId: user.companyId,
            objectId: meta?.objectId ?? OBJECT_API,
            operationId: meta?.operationId ?? METHOD_TO_OPERATION[method] ?? 1,
            entityKey: Number(req.params?.id) || 0,
            description: `${method} ${req.baseUrl ?? ''}${req.path ?? req.url}`,
            after: { status: 'success' },
          });
        } catch (err) {
          this.logger.error('request audit write failed', err);
        }
        return data;
      }),
    );
  }
}
