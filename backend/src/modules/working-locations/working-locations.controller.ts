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
import { WorkingLocationsService } from './services/working-locations.service';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators';
import { CreateWorkingLocationDto } from './dto/create-working-location.dto';
import { UpdateWorkingLocationDto } from './dto/update-working-location.dto';

const WORKING_LOCATION_PERMISSIONS = [
  'hr.shift.view',
  'hr.attendance.view',
  'hr.contract.view',
  'master_data.branch.view',
  'hr.*.view',
] as const;

/**
 * Working Locations Controller (IGDERP-270)
 * Manual CRUD for HQ-like work sites. Readable by HR roles + HS (clock-in
 * validation reads these); writes stay with HR admins.
 */
@Controller('working-locations')
@UseGuards(JwtAuthGuard)
export class WorkingLocationsController {
  constructor(private readonly svc: WorkingLocationsService) {}

  @Get()
  @UseGuards(PermissionsGuard)
  @Permissions(...WORKING_LOCATION_PERMISSIONS)
  async findAll(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
  ) {
    if (page || limit) {
      return this.svc.findAllPaginated(
        page ? parseInt(page) : 1,
        limit ? parseInt(limit) : 20,
        search,
        status,
      );
    }
    return this.svc.findAll();
  }

  @Get(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...WORKING_LOCATION_PERMISSIONS)
  async findById(@Param('id') id: string) {
    return this.svc.findById(id);
  }

  @Post()
  @UseGuards(PermissionsGuard)
  @Permissions(...WORKING_LOCATION_PERMISSIONS)
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() dto: CreateWorkingLocationDto) {
    return this.svc.create(dto);
  }

  @Put(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...WORKING_LOCATION_PERMISSIONS)
  async update(@Param('id') id: string, @Body() dto: UpdateWorkingLocationDto) {
    return this.svc.update(id, dto);
  }

  @Delete(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...WORKING_LOCATION_PERMISSIONS)
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id') id: string) {
    await this.svc.remove(id);
  }
}
