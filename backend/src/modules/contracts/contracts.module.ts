import { Module } from '@nestjs/common';
import { PasswordService } from '../../shared/services/password.service';
import { ContractsService } from './services/contracts.service';
import { ContractsImportService } from './services/contracts-import.service';
import { ContractsController } from './contracts.controller';
import { ContractsScheduler } from './contracts.scheduler';

@Module({
  controllers: [ContractsController],
  providers: [PasswordService, ContractsService, ContractsImportService, ContractsScheduler],
  exports: [ContractsService, ContractsImportService],
})
export class ContractsModule {}
