import { Module } from '@nestjs/common';
import { CommonModule } from '../common/common.module';
import { DatabaseModule } from '../db/database.module';
import { JobBoardModule } from '../job-board/job-board.module';
import { AlertsService } from './alerts.service';

@Module({
  imports: [DatabaseModule, CommonModule, JobBoardModule],
  providers: [AlertsService],
})
export class AlertsModule {}
