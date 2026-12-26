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
import { GradesService } from './services/grades.service';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators';
import { CreateGradeDto } from './dto/create-grade.dto';
import { UpdateGradeDto } from './dto/update-grade.dto';

/**
 * Grades Controller (IGDERP-277)
 * Staff-only tier ladder G1-G6.
 */
const GRADE_PERMISSIONS = ['hr.grade.view', 'hr.employee.view', 'hr.*.view'] as const;

@Controller('grades')
@UseGuards(JwtAuthGuard)
export class GradesController {
  constructor(private readonly svc: GradesService) {}

  @Get()
  @UseGuards(PermissionsGuard)
  @Permissions(...GRADE_PERMISSIONS)
  async findAll(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
  ) {
    if (page || limit) {
      return this.svc.findAllPaginated(page ? parseInt(page) : 1, limit ? parseInt(limit) : 20, search);
    }
    return this.svc.findAll();
  }

  @Get(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...GRADE_PERMISSIONS)
  async findById(@Param('id') id: string) {
    return this.svc.findById(id);
  }

  @Post()
  @UseGuards(PermissionsGuard)
  @Permissions(...GRADE_PERMISSIONS)
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() dto: CreateGradeDto) {
    return this.svc.create(dto);
  }

  @Put(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...GRADE_PERMISSIONS)
  async update(@Param('id') id: string, @Body() dto: UpdateGradeDto) {
    return this.svc.update(id, dto);
  }

  @Delete(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...GRADE_PERMISSIONS)
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id') id: string) {
    await this.svc.remove(id);
  }
}
