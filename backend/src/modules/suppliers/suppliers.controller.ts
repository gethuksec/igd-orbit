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
} from '@nestjs/common';
import { Request as ExpressRequest } from 'express';
import { SuppliersService } from './suppliers.service';
import { PrismaService } from '../../shared/services';
import { resolveProductPriceView } from '../../shared/utils/tier-pricing';
import { JwtAuthGuard, PermissionsGuard } from '../../shared/guards';
import { Permissions } from '../../shared/decorators';
import {
  CreateSupplierDto,
  UpdateSupplierDto,
  ListSuppliersDto,
} from './dto';

/**
 * Suppliers Controller (IGDERP-381)
 * Suppliers live in their own table and are served by SuppliersService —
 * this controller never touches customers. Supplier-only terminology.
 */
@Controller('suppliers')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SuppliersController {
  constructor(
    private readonly suppliersService: SuppliersService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * List suppliers with filters and search
   * GET /api/v1/suppliers
   * Permissions: All authenticated users
   */
  @Get()
  async findAll(@Query() query: ListSuppliersDto) {
    return this.suppliersService.findAll(query);
  }

  /**
   * Get supplier detail (with live debt aggregates)
   * GET /api/v1/suppliers/:id
   * Permissions: All authenticated users
   */
  @Get(':id')
  async findById(@Param('id') id: string) {
    return this.suppliersService.findById(id);
  }

  /**
   * Get products from supplier
   * GET /api/v1/suppliers/:id/products
   * Permissions: All authenticated users
   */
  @Get(':id/products')
  async getProducts(@Param('id') id: string) {
    // Verify it's a supplier (404 for anything else)
    await this.suppliersService.findById(id);

    const products = await this.prisma.product.findMany({
      where: {
        supplierId: id,
        deletedAt: null,
      },
      include: {
        tierPrices: { include: { tier: { select: { level: true, code: true } } } },
        category: {
          select: {
            id: true,
            name: true,
            code: true,
          },
        },
        brand: {
          select: {
            id: true,
            name: true,
            code: true,
          },
        },
        productStocks: true,
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    return {
      data: products.map((p) => ({
        id: p.id,
        sku: p.sku,
        barcode: p.barcode,
        name: p.name,
        category: p.category,
        brand: p.brand,
        costPrice: p.costPrice.toNumber(),
        sellingPrice: resolveProductPriceView(p).sellingPrice,
        totalStock: p.productStocks.reduce(
          (sum, stock) => sum + stock.quantityAvailable.toNumber() - stock.quantityReserved.toNumber(),
          0,
        ),
        isActive: p.isActive,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      })),
    };
  }

  /**
   * Get purchase history (stock movements where supplier is involved)
   * GET /api/v1/suppliers/:id/purchases
   * Permissions: All authenticated users
   */
  @Get(':id/purchases')
  async getPurchaseHistory(
    @Param('id') id: string,
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '10',
  ) {
    // Verify it's a supplier (404 for anything else)
    await this.suppliersService.findById(id);

    const pageNum = parseInt(page) || 1;
    const limitNum = parseInt(limit) || 10;
    const skip = (pageNum - 1) * limitNum;

    // Get product IDs from this supplier
    const supplierProductIds = await this.prisma.product.findMany({
      where: {
        supplierId: id,
        deletedAt: null,
      },
      select: {
        id: true,
      },
    });

    const productIds = supplierProductIds.map((p) => p.id);

    const [movements, total] = await Promise.all([
      this.prisma.stockMovement.findMany({
        where: {
          productId: { in: productIds },
          OR: [
            { referenceType: 'PURCHASE' },
            { movementType: 'IN', referenceType: 'ADJUSTMENT' },
          ],
        },
        include: {
          product: {
            select: {
              id: true,
              name: true,
              sku: true,
            },
          },
          warehouse: {
            select: {
              id: true,
              name: true,
              outlet: {
                select: {
                  id: true,
                  name: true,
                  code: true,
                },
              },
            },
          },
        },
        orderBy: {
          createdAt: 'desc',
        },
        skip,
        take: limitNum,
      }),
      this.prisma.stockMovement.count({
        where: {
          productId: { in: productIds },
          OR: [
            { referenceType: 'PURCHASE' },
            { movementType: 'IN', referenceType: 'ADJUSTMENT' },
          ],
        },
      }),
    ]);

    return {
      data: movements.map((m) => ({
        id: m.id,
        product: m.product,
        branch: m.warehouse?.outlet ?? null,
        movementType: m.movementType,
        referenceType: m.referenceType,
        quantity: m.quantityChange.toNumber(),
        quantityBefore: m.quantityBefore.toNumber(),
        quantityAfter: m.quantityAfter.toNumber(),
        notes: m.notes,
        createdBy: m.createdBy,
        createdAt: m.createdAt,
      })),
      meta: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum),
      },
    };
  }

  /**
   * Create new supplier (writes to suppliers only, never to customers)
   * POST /api/v1/suppliers
   * Permissions: CMO, SPV, HS, CS, ASA, CR
   */
  @Post()
  @Permissions('master_data.supplier.create', 'purchasing.supplier.create')
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Body() createSupplierDto: CreateSupplierDto,
    @Request() req: ExpressRequest & { user: any },
  ) {
    return this.suppliersService.create(createSupplierDto, req.user.id);
  }

  /**
   * Update supplier info
   * PUT /api/v1/suppliers/:id
   * Permissions: CMO, SPV, HS, CS, ASA
   */
  @Put(':id')
  @Permissions('master_data.supplier.edit', 'purchasing.supplier.edit')
  async update(
    @Param('id') id: string,
    @Body() updateSupplierDto: UpdateSupplierDto,
    @Request() req: ExpressRequest & { user: any },
  ) {
    return this.suppliersService.update(id, updateSupplierDto, req.user.id);
  }

  /**
   * Delete supplier (soft delete; blocked when products/POs/returns reference it)
   * DELETE /api/v1/suppliers/:id
   * Permissions: CMO, SPV
   */
  @Delete(':id')
  @Permissions('master_data.supplier.delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @Param('id') id: string,
    @Request() req: ExpressRequest & { user: any },
  ) {
    await this.suppliersService.softDelete(id, req.user.id);
  }
}
