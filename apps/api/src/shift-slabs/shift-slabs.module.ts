import { Module } from '@nestjs/common';

import { ShiftSlabsController } from './shift-slabs.controller';
import { ShiftSlabsRepository } from './shift-slabs.repository';
import { ShiftSlabsService } from './shift-slabs.service';

@Module({
  controllers: [ShiftSlabsController],
  providers: [ShiftSlabsService, ShiftSlabsRepository],
})
export class ShiftSlabsModule {}
