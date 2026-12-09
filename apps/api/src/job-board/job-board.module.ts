import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CommonModule } from '../common/common.module';
import { DatabaseModule } from '../db/database.module';
import { JobBoardController } from './job-board.controller';
import { JobBoardGateway } from './job-board.gateway';
import { JobBoardRepository } from './job-board.repository';
import { JobBoardService } from './job-board.service';

@Module({
  imports: [DatabaseModule, CommonModule, AuthModule],
  controllers: [JobBoardController],
  providers: [JobBoardGateway, JobBoardRepository, JobBoardService],
  exports: [JobBoardGateway, JobBoardRepository],
})
export class JobBoardModule {}
