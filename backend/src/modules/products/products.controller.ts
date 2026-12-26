import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
  HttpCode,
  HttpStatus,
  UseInterceptors,
  UploadedFile,
  Res,
  BadRequestException,
} from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { Request as ExpressRequest } from 'express';
import { ProductsService } from './products.service';
import { JwtAuthGuard, PermissionsGuard } from '../../shared/guards';
import { Permissions } from '../../shared/decorators';
import { CreateProductDto, UpdateProductDto, ListProductsDto, ConfirmProductImportDto } from './dto';

/**
 * Products Controller
 * Handles product management endpoints
 */
@Controller('products')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  /**
   * Get overall product statistics
   * GET /api/v1/products/statistics
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA
   */
  @Get('statistics')
  @Permissions('master_data.product.view', 'master_data.*.view', 'action.pos.create', 'action.pos.edit', 'action.service.smart_repair.create', 'action.service.smart_repair.work', 'inventory.stock.view', 'purchasing.po.view', 'purchasing.po.create')
  async getStatistics() {
    return this.productsService.getStatistics();
  }

  /**
   * List products with advanced filtering
   * GET /api/v1/products
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA
   */
  @Get()
  @Permissions('master_data.product.view', 'master_data.*.view', 'action.pos.create', 'action.pos.edit', 'action.service.smart_repair.create', 'action.service.smart_repair.work', 'inventory.stock.view', 'purchasing.po.view', 'purchasing.po.create')
  async findAll(@Query() query: ListProductsDto) {
    try {
      return await this.productsService.findAll(query);
    } catch (error) {
      console.error('Error in products.findAll:', error);
      throw error;
    }
  }

  /**
   * Export to CSV/Excel
   * GET /api/v1/products/export
   * Permissions: OWNER, CSO, CMO, SPV, HS, ASA
   * NOTE: Must be before @Get(':id') to avoid route conflict
   */
  @Get('export')
  @Permissions('master_data.product.view', 'master_data.*.view', 'action.pos.create', 'action.pos.edit', 'action.service.smart_repair.create', 'action.service.smart_repair.work', 'inventory.stock.view', 'purchasing.po.view', 'purchasing.po.create')
  async export(@Query() query: ListProductsDto, @Res() res: Response): Promise<void> {
    const csv = await this.productsService.exportToCSV(query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="products-${new Date().toISOString().split('T')[0]}.csv"`);
    res.send('\uFEFF' + csv); // BOM for Excel UTF-8 support
  }

  /**
   * Download the product XLSX import template (29 user columns)
   * GET /api/v1/products/import/template
   * Permissions: OWNER, CSO, CMO, SPV, HS, ASA
   * NOTE: Must be before @Get(':id') to avoid route conflict
   */
  @Get('import/template')
  @Permissions('master_data.product.view', 'master_data.*.view', 'action.pos.create', 'action.pos.edit', 'action.service.smart_repair.create', 'action.service.smart_repair.work', 'inventory.stock.view', 'purchasing.po.view', 'purchasing.po.create')
  async downloadImportTemplate(@Res() res: Response): Promise<void> {
    const buffer = await this.productsService.buildProductImportTemplate();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', 'attachment; filename="template-produk.xlsx"');
    res.send(buffer);
  }

  /**
   * Preview a product XLSX import (read-only, no writes)
   * POST /api/v1/products/import/preview
   * Permissions: CSO, CMO, SPV, ASA
   */
  @Post('import/preview')
  @Permissions('master_data.product.create')
  @UseInterceptors(FileInterceptor('file'))
  @HttpCode(HttpStatus.OK)
  async previewImport(@UploadedFile() file: any) {
    if (!file) {
      throw new BadRequestException('File is required');
    }
    return this.productsService.previewProductImport(file.buffer);
  }

  /**
   * Confirm a previewed product XLSX import (creates/updates + stocks)
   * POST /api/v1/products/import/confirm
   * Permissions: CSO, CMO, SPV, ASA
   */
  @Post('import/confirm')
  @Permissions('master_data.product.create')
  @HttpCode(HttpStatus.OK)
  async confirmImport(
    @Body() dto: ConfirmProductImportDto,
    @Request() req: ExpressRequest & { user: any },
  ) {
    return this.productsService.confirmProductImport(dto, req.user.id);
  }

  /**
   * Export all active non-deleted products as XLSX (round-trip import format)
   * GET /api/v1/products/import/export
   * Permissions: OWNER, CSO, CMO, SPV, HS, ASA
   * NOTE: Must be before @Get(':id') to avoid route conflict
   */
  @Get('import/export')
  @Permissions('master_data.product.view', 'master_data.*.view', 'action.pos.create', 'action.pos.edit', 'action.service.smart_repair.create', 'action.service.smart_repair.work', 'inventory.stock.view', 'purchasing.po.view', 'purchasing.po.create')
  async exportImport(@Res() res: Response): Promise<void> {
    const buffer = await this.productsService.exportProductsToXlsx();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', 'attachment; filename="ekspor-produk.xlsx"');
    res.send(buffer);
  }

  /**
   * FIFO cost-origin detail for the product-detail tab
   * GET /api/v1/products/:id/cost-origin
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA
   */
  @Get(':id/cost-origin')
  @Permissions('master_data.product.view', 'master_data.*.view', 'action.pos.create', 'action.pos.edit', 'action.service.smart_repair.create', 'action.service.smart_repair.work', 'inventory.stock.view', 'purchasing.po.view', 'purchasing.po.create')
  async getCostOrigin(@Param('id') id: string) {
    return this.productsService.getCostOrigin(id);
  }

  /**
   * Get product detail with stock info
   * GET /api/v1/products/:id
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA
   */
  @Get(':id')
  @Permissions('master_data.product.view', 'master_data.*.view', 'action.pos.create', 'action.pos.edit', 'action.service.smart_repair.create', 'action.service.smart_repair.work', 'inventory.stock.view', 'purchasing.po.view', 'purchasing.po.create')
  async findById(@Param('id') id: string) {
    return this.productsService.findById(id, true);
  }

  /**
   * Get product sales statistics (total sold, total revenue)
   * GET /api/v1/products/:id/sales-stats
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA
   */
  @Get(':id/sales-stats')
  @Permissions('master_data.product.view', 'master_data.*.view', 'action.pos.create', 'action.pos.edit', 'action.service.smart_repair.create', 'action.service.smart_repair.work', 'inventory.stock.view', 'purchasing.po.view', 'purchasing.po.create')
  async getSalesStats(@Param('id') id: string) {
    return this.productsService.getProductSalesStats(id);
  }

  /**
   * Create new product
   * POST /api/v1/products
   * Permissions: OWNER, CSO, CMO, SPV, HS, ASA
   */
  @Post()
  @Permissions('master_data.product.create')
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Body() createProductDto: CreateProductDto,
    @Request() req: ExpressRequest & { user: any },
  ) {
    return this.productsService.create(createProductDto, req.user.id);
  }

  /**
   * Update product
   * PUT /api/v1/products/:id
   * Permissions: CSO, CMO, SPV, HS, ASA
   */
  @Put(':id')
  @Permissions('master_data.product.edit')
  async update(
    @Param('id') id: string,
    @Body() updateProductDto: UpdateProductDto,
    @Request() req: ExpressRequest & { user: any },
  ) {
    return this.productsService.update(id, updateProductDto, req.user.id);
  }

  /**
   * Soft delete product
   * DELETE /api/v1/products/:id
   * Permissions: CSO, SPV (with approval if has stock)
   */
  @Delete(':id')
  @Permissions('master_data.product.delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @Param('id') id: string,
    @Request() req: ExpressRequest & { user: any },
  ) {
    await this.productsService.softDelete(id, req.user.id);
  }

  /**
   * Duplicate product with new SKU
   * POST /api/v1/products/:id/duplicate
   * Permissions: CSO, CMO, SPV, HS, ASA
   */
  @Post(':id/duplicate')
  @Permissions('master_data.product.create')
  @HttpCode(HttpStatus.CREATED)
  async duplicate(
    @Param('id') id: string,
    @Request() req: ExpressRequest & { user: any },
  ) {
    return this.productsService.duplicate(id, req.user.id);
  }

  /**
   * Get stock across all branches
   * GET /api/v1/products/:id/stock
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA
   */
  @Get(':id/stock')
  @Permissions('master_data.product.view', 'master_data.*.view', 'action.pos.create', 'action.pos.edit', 'action.service.smart_repair.create', 'action.service.smart_repair.work', 'inventory.stock.view', 'purchasing.po.view', 'purchasing.po.create')
  async getStock(@Param('id') id: string) {
    return this.productsService.getStock(id);
  }

  /**
   * Get product activity history
   * GET /api/v1/products/:id/activity
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA
   */
  @Get(':id/activity')
  @Permissions('master_data.product.view', 'master_data.*.view', 'action.pos.create', 'action.pos.edit', 'action.service.smart_repair.create', 'action.service.smart_repair.work', 'inventory.stock.view', 'purchasing.po.view', 'purchasing.po.create')
  async getActivityHistory(
    @Param('id') id: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const pageNum = page ? parseInt(page, 10) : 1;
    const limitNum = limit ? parseInt(limit, 10) : 10;
    return this.productsService.getActivityHistory(id, pageNum, limitNum);
  }

  /**
   * Bulk import via CSV
   * POST /api/v1/products/import
   * Permissions: CSO, CMO, SPV, ASA
   */
  @Post('import')
  @Permissions('master_data.product.create')
  @UseInterceptors(FileInterceptor('file'))
  @HttpCode(HttpStatus.OK)
  async import(
    @UploadedFile() file: any,
    @Request() req: ExpressRequest & { user: any },
  ) {
    if (!file) {
      throw new BadRequestException('File is required');
    }
    return this.productsService.importFromCSV(file.buffer.toString('utf-8'), req.user.id);
  }

}

