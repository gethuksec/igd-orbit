import { Module } from '@nestjs/common';
import { PublicController } from './public.controller';
import { ServiceModule } from '../service/service.module';

@Module({
  imports: [ServiceModule],
  controllers: [PublicController],
})
export class PublicModule {}
