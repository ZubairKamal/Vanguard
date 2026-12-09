import { Module } from '@nestjs/common';
import { SpecialJournalsController } from './special-journals.controller';
import { SpecialJournalsService } from './special-journals.service';
import { SpecialJournalsRepository } from './special-journals.repository';

@Module({
  controllers: [SpecialJournalsController],
  providers: [SpecialJournalsService, SpecialJournalsRepository],
})
export class SpecialJournalsModule {}
