import { Module } from '@nestjs/common';

import { CommonModule } from '../common/common.module';
import { QuotationsRepository } from './quotations.repository';
import { QuotationsService } from './quotations.service';
import { QuotationsController } from './quotations.controller';
import { SalesOrdersRepository } from './sales-orders.repository';
import { SalesOrdersService } from './sales-orders.service';
import { SalesOrdersController } from './sales-orders.controller';
import { JobCardsRepository } from './job-cards.repository';
import { JobCardsService } from './job-cards.service';
import { JobCardsController } from './job-cards.controller';
import { ChallansRepository } from './challans.repository';
import { ChallansService } from './challans.service';
import { ChallansController } from './challans.controller';
import { InvoicesRepository } from './invoices.repository';
import { InvoicesService } from './invoices.service';
import { InvoicesController } from './invoices.controller';
import { MachinesController } from './machines.controller';

/** Sales pipeline: Quotation -> PO -> Job Card -> Challan -> Invoice. */
@Module({
  imports: [CommonModule],
  controllers: [
    QuotationsController,
    SalesOrdersController,
    JobCardsController,
    ChallansController,
    InvoicesController,
    MachinesController,
  ],
  providers: [
    QuotationsRepository,
    QuotationsService,
    SalesOrdersRepository,
    SalesOrdersService,
    JobCardsRepository,
    JobCardsService,
    ChallansRepository,
    ChallansService,
    InvoicesRepository,
    InvoicesService,
  ],
})
export class SalesModule {}
