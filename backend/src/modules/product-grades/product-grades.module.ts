import { Module } from '@nestjs/common';
import { ProductGradesController } from './product-grades.controller';
import { ProductGradesService } from './product-grades.service';
import { PrismaService } from '../../shared/services';

/**
 * Product Grades Module (IGDERP-333)
 * Global grade master shared by every category.
 */
@Module({
  controllers: [ProductGradesController],
  providers: [ProductGradesService, PrismaService],
  exports: [ProductGradesService],
})
export class ProductGradesModule {}
