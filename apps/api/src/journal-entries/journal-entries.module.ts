import { Module } from '@nestjs/common';
import { JournalEntriesController } from './journal-entries.controller';
import { JournalEntriesService } from './journal-entries.service';
import { JournalEntriesRepository } from './journal-entries.repository';

@Module({
  controllers: [JournalEntriesController],
  providers: [JournalEntriesService, JournalEntriesRepository],
})
export class JournalEntriesModule {}
