import { Module } from '@nestjs/common';
import { CommonModule } from '../common/common.module';
import { DatabaseModule } from '../db/database.module';
import { JobBoardModule } from '../job-board/job-board.module';
import { AssistantController } from './assistant.controller';
import { AssistantRepository } from './assistant.repository';
import { AssistantService } from './assistant.service';

@Module({
  imports: [DatabaseModule, CommonModule, JobBoardModule],
  controllers: [AssistantController],
  providers: [AssistantRepository, AssistantService],
})
export class AssistantModule {}
