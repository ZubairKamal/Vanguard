import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { TerminusModule } from '@nestjs/terminus';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';

import { AccountsModule } from './accounts/accounts.module';
import { AppController } from './app.controller';
import { AuthModule } from './auth/auth.module';
import { CompaniesModule } from './companies/companies.module';
import { CustomersModule } from './customers/customers.module';
import { JournalEntriesModule } from './journal-entries/journal-entries.module';
import { LedgerModule } from './ledger/ledger.module';
import { SpecialJournalsModule } from './special-journals/special-journals.module';
import { ItemsModule } from './items/items.module';
import { StockModule } from './stock/stock.module';
import { SalesModule } from './sales/sales.module';
import { SuppliesModule } from './supplies/supplies.module';
import { VendorsModule } from './vendors/vendors.module';
import { CommonModule } from './common/common.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { AuditInterceptor } from './common/interceptors/audit.interceptor';
import { CompanyScopeGuard } from './common/guards/company-scope.guard';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { PermissionsGuard } from './common/guards/permissions.guard';
import { DatabaseModule } from './db/database.module';
import { HealthController } from './health/health.controller';
import { HealthService } from './health/health.service';
import { UsersModule } from './users/users.module';
import { VouchersModule } from './vouchers/vouchers.module';
import { JobBoardModule } from './job-board/job-board.module';
import { AlertsModule } from './alerts/alerts.module';
import { DepartmentsModule } from './departments/departments.module';
import { EmployeesModule } from './employees/employees.module';
import { ShiftSlabsModule } from './shift-slabs/shift-slabs.module';
import { AttendanceModule } from './attendance/attendance.module';
import { LoansModule } from './loans/loans.module';
import { PayrollModule } from './payroll/payroll.module';
import { ReportsModule } from './reports/reports.module';
import { WhatsAppModule } from './whatsapp/whatsapp.module';
import { AssistantModule } from './assistant/assistant.module';
import { RbacModule } from './rbac/rbac.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env', '../../.env'] }),
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.LOG_LEVEL ?? 'info',
      },
    }),
    TerminusModule,
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }]),
    DatabaseModule,
    CommonModule,
    AuthModule,
    CompaniesModule,
    UsersModule,
    AccountsModule,
    CustomersModule,
    VendorsModule,
    VouchersModule,
    JournalEntriesModule,
    SpecialJournalsModule,
    LedgerModule,
    ItemsModule,
    SuppliesModule,
    StockModule,
    SalesModule,
    JobBoardModule,
    AlertsModule,
    DepartmentsModule,
    EmployeesModule,
    ShiftSlabsModule,
    AttendanceModule,
    LoansModule,
    PayrollModule,
    WhatsAppModule,
    AssistantModule,
    RbacModule,
    ReportsModule,
  ],
  controllers: [AppController, HealthController],
  providers: [
    HealthService,
    // guard order: rate limit -> authenticate -> authorize -> company scope
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_GUARD, useClass: CompanyScopeGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
  ],
})
export class AppModule {}
