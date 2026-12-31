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
import { DivisionsService } from './services/divisions.service';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators';
import { CreateDivisionDto } from './dto/create-division.dto';
import { UpdateDivisionDto } from './dto/update-division.dto';

/**
 * Divisions Controller (IGDERP-277)
 * Layer below Department — structure editable via departmentId.
 */
const DIVISION_PERMISSIONS = ['hr.division.view', 'hr.employee.view', 'hr.*.view'] as const;

@Controller('divisions')
@UseGuards(JwtAuthGuard)
export class DivisionsController {
  constructor(private readonly svc: DivisionsService) {}

  @Get()
  @UseGuards(PermissionsGuard)
  @Permissions(...DIVISION_PERMISSIONS)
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
  @Permissions(...DIVISION_PERMISSIONS)
  async findById(@Param('id') id: string) {
    return this.svc.findById(id);
  }

  @Post()
  @UseGuards(PermissionsGuard)
  @Permissions(...DIVISION_PERMISSIONS)
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() dto: CreateDivisionDto) {
    return this.svc.create(dto);
  }

  @Put(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...DIVISION_PERMISSIONS)
  async update(@Param('id') id: string, @Body() dto: UpdateDivisionDto) {
    return this.svc.update(id, dto);
  }

  @Delete(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...DIVISION_PERMISSIONS)
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id') id: string) {
    await this.svc.remove(id);
  }
}
