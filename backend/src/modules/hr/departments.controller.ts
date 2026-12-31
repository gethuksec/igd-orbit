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
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators';
import { DepartmentsService } from './services/departments.service';
import { CreateDepartmentDto } from './dto/create-department.dto';
import { UpdateDepartmentDto } from './dto/update-department.dto';

const DEPARTMENT_WRITE_PERMISSIONS = [
  'hr.department.view',
  'hr.employee.view',
  'hr.*.view',
] as const;

@Controller('departments')
@UseGuards(JwtAuthGuard)
export class DepartmentsController {
  constructor(private readonly departmentsService: DepartmentsService) {}

  @Get()
  async findAll(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
  ) {
    if (page || limit) {
      const pageNum = page ? parseInt(page) : 1;
      const limitNum = limit ? parseInt(limit) : 20;
      return await this.departmentsService.findAllPaginated(
        pageNum,
        limitNum,
        search,
        status,
      );
    }
    return await this.departmentsService.findAll();
  }

  @Get(':id')
  async findById(@Param('id') id: string) {
    return await this.departmentsService.findById(id);
  }

  @Post()
  @UseGuards(PermissionsGuard)
  @Permissions(...DEPARTMENT_WRITE_PERMISSIONS)
  async create(@Body() dto: CreateDepartmentDto) {
    return await this.departmentsService.create(dto);
  }

  @Put(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...DEPARTMENT_WRITE_PERMISSIONS)
  async update(@Param('id') id: string, @Body() dto: UpdateDepartmentDto) {
    return await this.departmentsService.update(id, dto);
  }

  @Delete(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...DEPARTMENT_WRITE_PERMISSIONS)
  @HttpCode(HttpStatus.OK)
  async remove(@Param('id') id: string) {
    return await this.departmentsService.remove(id);
  }
}
