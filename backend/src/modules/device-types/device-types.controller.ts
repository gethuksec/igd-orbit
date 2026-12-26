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
  ParseUUIDPipe,
} from '@nestjs/common';
import { DeviceTypesService } from './device-types.service';
import { JwtAuthGuard, PermissionsGuard } from '../../shared/guards';
import { Permissions } from '../../shared/decorators';
import {
  CreateDeviceTypeDto,
  UpdateDeviceTypeDto,
  ListDeviceTypesDto,
} from './dto';

const DEVICE_TYPES_READ_PERMS = [
  'master_data.device_type.view',
  'master_data.*.view',
  'action.service.smart_repair.create',
  'action.service.smart_repair.work',
  'action.service.smart_repair.queue_all',
  'service.order.view',
];

/**
 * Device Types Controller (IGDERP-169)
 * Master data for Smart Repair device types.
 */
@Controller('device-types')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class DeviceTypesController {
  constructor(private readonly deviceTypesService: DeviceTypesService) {}

  @Get()
  @Permissions(...DEVICE_TYPES_READ_PERMS)
  async findAll(@Query() query: ListDeviceTypesDto) {
    return this.deviceTypesService.findAll(query);
  }

  /** Active device types for intake dropdowns (must be before :id route) */
  @Get('active')
  @Permissions(...DEVICE_TYPES_READ_PERMS)
  async findActive() {
    return this.deviceTypesService.findActive();
  }

  @Get(':id')
  @Permissions(...DEVICE_TYPES_READ_PERMS)
  async findById(@Param('id', ParseUUIDPipe) id: string) {
    return this.deviceTypesService.findById(id);
  }

  @Post()
  @Permissions('master_data.device_type.view', 'master_data.service_type.edit', 'master_data.attribute.create', 'master_data.attribute.edit', 'master_data.attribute.delete')
  async create(@Body() dto: CreateDeviceTypeDto) {
    return this.deviceTypesService.create(dto);
  }

  @Put(':id')
  @Permissions('master_data.device_type.view', 'master_data.service_type.edit', 'master_data.attribute.create', 'master_data.attribute.edit', 'master_data.attribute.delete')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateDeviceTypeDto) {
    return this.deviceTypesService.update(id, dto);
  }

  @Delete(':id')
  @Permissions('master_data.device_type.view', 'master_data.service_type.edit', 'master_data.attribute.create', 'master_data.attribute.edit', 'master_data.attribute.delete')
  async delete(@Param('id', ParseUUIDPipe) id: string) {
    await this.deviceTypesService.delete(id);
    return { id, deleted: true };
  }
}
