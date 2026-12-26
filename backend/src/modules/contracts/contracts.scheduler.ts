import { Injectable, OnModuleInit } from '@nestjs/common';
import { SchedulerService } from '../../shared/modules/scheduler';
import { ContractsService } from './services/contracts.service';

@Injectable()
export class ContractsScheduler implements OnModuleInit {
  constructor(
    private readonly scheduler: SchedulerService,
    private readonly contracts: ContractsService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.scheduler.register('contracts.activate-due-drafts', () => this.contracts.activateDueDrafts());
    this.scheduler.register('contracts.expire-overdue-contracts', () => this.contracts.expireOverdueContracts());
    await this.scheduler.schedule('contracts.activate-due-drafts', {
      pattern: '5 0 * * *',
      tz: 'Asia/Jakarta',
    });
    await this.scheduler.schedule('contracts.expire-overdue-contracts', {
      pattern: '5 0 * * *',
      tz: 'Asia/Jakarta',
    });
  }
}
