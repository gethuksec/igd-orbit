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
import { PositionsService } from './services/positions.service';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators';
import { CreatePositionDto } from './dto/create-position.dto';
import { UpdatePositionDto } from './dto/update-position.dto';
import { UpdatePositionGradesDto } from './dto/update-position-grades.dto';

/**
 * Positions Controller (IGDERP-277)
 * Job-title master — replaces Employee.position free text.
 */
const POSITION_PERMISSIONS = ['hr.position.view', 'hr.employee.view', 'hr.*.view'] as const;

@Controller('positions')
@UseGuards(JwtAuthGuard)
export class PositionsController {
  constructor(private readonly svc: PositionsService) {}

  @Get()
  @UseGuards(PermissionsGuard)
  @Permissions(...POSITION_PERMISSIONS)
  async findAll(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('rank') rank?: string,
    @Query('includeInactive') includeInactive?: string,
    @Query('status') status?: string,
  ) {
    if (page || limit || rank) {
      return this.svc.findAllPaginated(
        page ? parseInt(page) : 1,
        limit ? parseInt(limit) : 20,
        search,
        rank !== undefined ? parseInt(rank) : undefined,
        includeInactive === 'true',
        status,
      );
    }
    return this.svc.findAll();
  }

  @Get(':id/grades')
  @UseGuards(PermissionsGuard)
  @Permissions(...POSITION_PERMISSIONS)
  async getGrades(@Param('id') id: string) {
    return this.svc.getGradesByPosition(id);
  }

  @Get(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...POSITION_PERMISSIONS)
  async findById(@Param('id') id: string) {
    return this.svc.findById(id);
  }

  @Post()
  @UseGuards(PermissionsGuard)
  @Permissions(...POSITION_PERMISSIONS)
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() dto: CreatePositionDto) {
    return this.svc.create(dto);
  }

  @Put(':id/grades')
  @UseGuards(PermissionsGuard)
  @Permissions(...POSITION_PERMISSIONS)
  async updateGrades(@Param('id') id: string, @Body() dto: UpdatePositionGradesDto) {
    return this.svc.updateGrades(id, dto.gradeIds);
  }

  @Put(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...POSITION_PERMISSIONS)
  async update(@Param('id') id: string, @Body() dto: UpdatePositionDto) {
    return this.svc.update(id, dto);
  }

  @Delete(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...POSITION_PERMISSIONS)
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id') id: string) {
    await this.svc.remove(id);
  }
}
