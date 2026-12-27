import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Param,
  Query,
  Body,
  HttpCode,
  HttpStatus,
  UseGuards,
  NotFoundException,
} from '@nestjs/common';
import { ProductGradesService } from './product-grades.service';
import { CreateProductGradeDto, UpdateProductGradeDto } from './dto';
import { JwtAuthGuard, PermissionsGuard } from '../../shared/guards';
import { Permissions } from '../../shared/decorators';

/**
 * Product Grades Controller (IGDERP-333)
 * Global grade master (one list for every category). Routes mirror the
 * retired per-category grade routes; role gates are unchanged.
 */
@Controller('product-grades')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ProductGradesController {
  constructor(private readonly productGradesService: ProductGradesService) {}

  /**
   * Generate a fresh unique grade code for the grade popup Generate button.
   * GET /api/v1/product-grades/generate-code
   * NOTE: registered before ':id' — Express matches routes in order.
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA
   */
  @Get('generate-code')
  @Permissions('master_data.product_grade.view', 'master_data.product.view', 'master_data.*.view')
  async generateGradeCode() {
    return { code: await this.productGradesService.generateGradeCode() };
  }

  /**
   * List global grades.
   * GET /api/v1/product-grades?activeOnly=true&search=ori
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA
   */
  @Get()
  @Permissions('master_data.product_grade.view', 'master_data.product.view', 'master_data.*.view')
  async listGrades(
    @Query('activeOnly') activeOnly?: string,
    @Query('search') search?: string,
  ) {
    return this.productGradesService.listGrades(activeOnly === 'true', search);
  }

  /**
   * Get one global grade.
   * GET /api/v1/product-grades/:id
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA
   */
  @Get(':id')
  @Permissions('master_data.product_grade.view', 'master_data.product.view', 'master_data.*.view')
  async findById(@Param('id') id: string) {
    const grades = await this.productGradesService.listGrades(false);
    const grade = grades.find((g) => g.id === id);
    if (!grade) {
      throw new NotFoundException('Grade not found');
    }
    return grade;
  }

  /**
   * Create a global grade.
   * POST /api/v1/product-grades
   * Permissions: CSO, CMO, SPV, HS, ASA
   */
  @Post()
  @Permissions('master_data.product_grade.view', 'master_data.product.edit', 'master_data.attribute.create')
  @HttpCode(HttpStatus.CREATED)
  async createGrade(@Body() dto: CreateProductGradeDto) {
    return this.productGradesService.createGrade(dto);
  }

  /**
   * Update a global grade (rename / recode / activate toggle).
   * PUT /api/v1/product-grades/:id
   * Permissions: CSO, CMO, SPV, HS, ASA
   */
  @Put(':id')
  @Permissions('master_data.product_grade.view', 'master_data.product.edit', 'master_data.attribute.edit')
  async updateGrade(@Param('id') id: string, @Body() dto: UpdateProductGradeDto) {
    return this.productGradesService.updateGrade(id, dto);
  }

  /**
   * Soft-delete a global grade (isActive=false). Blocked while products reference it.
   * DELETE /api/v1/product-grades/:id
   * Permissions: CSO, CMO, SPV, HS, ASA
   */
  @Delete(':id')
  @Permissions('master_data.product_grade.view', 'master_data.product.edit', 'master_data.attribute.delete')
  async deleteGrade(@Param('id') id: string) {
    await this.productGradesService.deleteGrade(id);
    return { success: true };
  }
}
