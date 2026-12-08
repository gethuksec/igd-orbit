import { Module } from '@nestjs/common';
import { MutasiController } from './mutasi.controller';
import { MutasiService } from './mutasi.service';

@Module({
  providers: [MutasiService],
  controllers: [MutasiController],
  exports: [MutasiService],
})
export class MutasiModule {}
