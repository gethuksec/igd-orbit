import { Module } from '@nestjs/common';
import { PosController } from './pos.controller';
import { PosService } from './pos.service';
import { MandatoryRulesModule } from '../mandatory-rules/mandatory-rules.module';
import { FinanceModule } from '../finance/finance.module';

@Module({
  imports: [MandatoryRulesModule, FinanceModule],
  controllers: [PosController],
  providers: [PosService],
  exports: [PosService],
})
export class PosModule {}
