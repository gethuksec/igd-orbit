import { Module } from '@nestjs/common';
import { PosController } from './pos.controller';
import { PosService } from './pos.service';
import { MandatoryRulesModule } from '../mandatory-rules/mandatory-rules.module';

@Module({
  imports: [MandatoryRulesModule],
  controllers: [PosController],
  providers: [PosService],
  exports: [PosService],
})
export class PosModule {}
