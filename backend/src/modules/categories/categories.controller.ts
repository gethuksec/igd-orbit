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
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { CategoriesService } from './categories.service';
import { JwtAuthGuard, PermissionsGuard } from '../../shared/guards';
import { Permissions } from '../../shared/decorators';
import { CreateCategoryDto, UpdateCategoryDto } from './dto';

/**
 * Categories Controller
 * Handles category management endpoints
 */
@Controller('categories')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class CategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  /**
   * List categories in tree structure
   * GET /api/v1/categories?tree=true
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA
   */
  @Get()
  @Permissions('master_data.category.view', 'master_data.product.view', 'master_data.*.view', 'action.pos.create', 'action.pos.edit')
  async findAll(@Query('tree') tree?: string, @Query('page') page?: string, @Query('limit') limit?: string, @Query('search') search?: string, @Query('filter[isActive]') isActive?: string) {
    try {
      // If tree=true, return tree structure
      if (tree === 'true') {
        return await this.categoriesService.findAll();
      }
      
      // Otherwise return paginated list
      const pageNum = page ? parseInt(page) : 1;
      const limitNum = limit ? parseInt(limit) : 20;
      const isActiveBool = isActive === 'true' ? true : isActive === 'false' ? false : undefined;
      
      return await this.categoriesService.findAllPaginated(pageNum, limitNum, search, isActiveBool);
    } catch (error) {
      console.error('Error in categories.findAll:', error);
      throw error;
    }
  }

  /**
   * Get category tree (alias for findAll)
   * GET /api/v1/categories/tree
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA
   */
  @Get('tree')
  @Permissions('master_data.category.view', 'master_data.product.view', 'master_data.*.view', 'action.pos.create', 'action.pos.edit')
  async findTree() {
    return this.categoriesService.findTree();
  }

  /**
   * Generate a fresh unique category code for the popup Generate button.
   * GET /api/v1/categories/generate-code
   * NOTE: registered before ':id' — Express matches routes in order.
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA
   */
  @Get('generate-code')
  @Permissions('master_data.category.view', 'master_data.product.view', 'master_data.*.view', 'action.pos.create', 'action.pos.edit')
  async generateCode() {
    return { code: await this.categoriesService.generateCode() };
  }

  /**
   * Get category with subcategories
   * GET /api/v1/categories/:id
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA
   */
  @Get(':id')
  @Permissions('master_data.category.view', 'master_data.product.view', 'master_data.*.view', 'action.pos.create', 'action.pos.edit')
  async findById(@Param('id') id: string) {
    return this.categoriesService.findById(id);
  }

  /**
   * Create category
   * POST /api/v1/categories
   * Permissions: CSO, CMO, SPV, HS, ASA
   */
  @Post()
  @Permissions('master_data.category.create')
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() createCategoryDto: CreateCategoryDto) {
    return this.categoriesService.create(createCategoryDto);
  }

  /**
   * Update category
   * PUT /api/v1/categories/:id
   * Permissions: CSO, CMO, SPV, HS, ASA
   */
  @Put(':id')
  @Permissions('master_data.category.edit')
  async update(
    @Param('id') id: string,
    @Body() updateCategoryDto: UpdateCategoryDto,
  ) {
    return this.categoriesService.update(id, updateCategoryDto);
  }

  /**
   * Delete category
   * DELETE /api/v1/categories/:id
   * Permissions: CSO, SPV
   */
  @Delete(':id')
  @Permissions('master_data.category.delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param('id') id: string) {
    await this.categoriesService.delete(id);
  }

  /**
   * Reorder categories
   * POST /api/v1/categories/reorder
   * Permissions: CSO, CMO, SPV, HS, ASA
   */
  @Post('reorder')
  @Permissions('master_data.category.edit')
  @HttpCode(HttpStatus.OK)
  async reorder(@Body() body: { orders: Array<{ id: string; sortOrder: number }> }) {
    await this.categoriesService.reorder(body.orders);
    return { message: 'Categories reordered successfully' };
  }
}

