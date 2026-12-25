import { Module } from '@nestjs/common';
import { PosController } from './pos.controller';
import { PosService } from './pos.service';
import { PosTransferOutletService } from './pos-transfer-outlet.service';
import { MandatoryRulesModule } from '../mandatory-rules/mandatory-rules.module';
import { FinanceModule } from '../finance/finance.module';

@Module({
  imports: [MandatoryRulesModule, FinanceModule],
  controllers: [PosController],
  providers: [PosService, PosTransferOutletService],
  exports: [PosService, PosTransferOutletService],
})
export class PosModule {}
