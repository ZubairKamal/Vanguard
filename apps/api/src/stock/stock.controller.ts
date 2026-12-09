import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@vanguard/shared';

import { AuditMeta, CurrentUser, RequirePermissions } from '../common/decorators';
import { parsePagination } from '../common/pagination';
import { idempotencyKey } from '../common/idempotency';
import { StockService } from './stock.service';
import type { StockMovementCreate } from './stock.repository';

const OBJECT_MOVEMENTS = 133;

@ApiTags('stock')
@Controller('stock')
export class StockController {
  constructor(private readonly stock: StockService) {}

  @Get('movements')
  @RequirePermissions('inventory', 'view')
  movements(
    @CurrentUser() user: AuthUser,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('q') q?: string,
    @Query('item_id') itemId?: string,
    @Query('supply_id') supplyId?: string,
    @Query('direction') direction?: string,
  ) {
    const num = (v?: string, name?: string) => {
      if (v === undefined) return undefined;
      const n = Number(v);
      if (!Number.isInteger(n)) throw new BadRequestException(`${name} must be an integer`);
      return n;
    };
    if (direction !== undefined && direction !== 'in' && direction !== 'out') {
      throw new BadRequestException("direction must be 'in' or 'out'");
    }
    const item_id = num(itemId, 'item_id');
    const supply_id = num(supplyId, 'supply_id');
    return this.stock.listMovements(user.companyId, {
      ...parsePagination({ page, pageSize, q }),
      ...(item_id !== undefined ? { item_id } : {}),
      ...(supply_id !== undefined ? { supply_id } : {}),
      ...(direction ? { direction } : {}),
    });
  }

  @Post('movements')
  @RequirePermissions('inventory', 'add')
  @AuditMeta(OBJECT_MOVEMENTS, 2)
  createMovement(
    @Body() input: Omit<StockMovementCreate, 'company_id'> & { idempotency_key?: string },
    @Headers('idempotency-key') headerKey: string | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    return this.stock.createMovement(user, input, idempotencyKey(headerKey, input));
  }

  @Get('levels')
  @RequirePermissions('inventory', 'view')
  levels(@CurrentUser() user: AuthUser) {
    return this.stock.listLevels(user.companyId);
  }

  @Get('low')
  @RequirePermissions('inventory', 'view')
  low(@CurrentUser() user: AuthUser) {
    return this.stock.listLowStock(user.companyId);
  }
}
