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
import { CustomerTypesService } from './customer-types.service';
import { JwtAuthGuard, PermissionsGuard } from '../../shared/guards';
import { Permissions } from '../../shared/decorators';
import { CreateCustomerTypeDto, UpdateCustomerTypeDto, ListCustomerTypesDto } from './dto';

/**
 * Customer Types Controller
 * Handles customer type management endpoints
 */
@Controller('customer-types')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class CustomerTypesController {
  constructor(private readonly customerTypesService: CustomerTypesService) {}

  /**
   * List all customer types
   * GET /api/v1/customer-types
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA
   */
  @Get()
  @Permissions('master_data.customer_type.view', 'master_data.customer.view', 'master_data.*.view', 'action.pos.create', 'action.pos.edit', 'action.service.smart_repair.create', 'action.service.smart_repair.work')
  async findAll(@Query() query: ListCustomerTypesDto) {
    try {
      return await this.customerTypesService.findAll(query);
    } catch (error) {
      console.error('Error in customerTypes.findAll:', error);
      throw error;
    }
  }

  /**
   * Get customer type detail
   * GET /api/v1/customer-types/:id
   * Permissions: OWNER, CFO, MGR, CSO, CMO, SPV, HS, ASA
   */
  @Get(':id')
  @Permissions('master_data.customer_type.view', 'master_data.customer.view', 'master_data.*.view', 'action.pos.create', 'action.pos.edit', 'action.service.smart_repair.create', 'action.service.smart_repair.work')
  async findById(@Param('id') id: string) {
    return this.customerTypesService.findById(id);
  }

  /**
   * Create customer type
   * POST /api/v1/customer-types
   * Permissions: CSO, CMO, SPV, HS, ASA
   */
  @Post()
  @Permissions('master_data.customer_type.view', 'master_data.customer.edit', 'master_data.attribute.create')
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() createCustomerTypeDto: CreateCustomerTypeDto) {
    return this.customerTypesService.create(createCustomerTypeDto);
  }

  /**
   * Update customer type
   * PUT /api/v1/customer-types/:id
   * Permissions: CSO, CMO, SPV, HS, ASA
   */
  @Put(':id')
  @Permissions('master_data.customer_type.view', 'master_data.customer.edit', 'master_data.attribute.edit')
  async update(
    @Param('id') id: string,
    @Body() updateCustomerTypeDto: UpdateCustomerTypeDto,
  ) {
    return this.customerTypesService.update(id, updateCustomerTypeDto);
  }

  /**
   * Delete customer type (soft delete)
   * DELETE /api/v1/customer-types/:id
   * Permissions: CSO, SPV
   */
  @Delete(':id')
  @Permissions('master_data.customer_type.view', 'master_data.customer.edit', 'master_data.attribute.delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param('id') id: string) {
    await this.customerTypesService.delete(id);
  }
}
