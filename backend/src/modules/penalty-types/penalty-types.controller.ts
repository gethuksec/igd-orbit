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
import { PenaltyTypesService } from './penalty-types.service';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators';
import { CreatePenaltyTypeDto, UpdatePenaltyTypeDto, ListPenaltyTypesDto } from './dto';

const PENALTY_TYPE_PERMISSIONS = ['hr.penalty_type.view', 'hr.*.view'] as const;

/**
 * Penalty Types Controller (IGDERP-261)
 * HR master-data endpoints
 */
@Controller('penalty-types')
@UseGuards(JwtAuthGuard)
export class PenaltyTypesController {
  constructor(private readonly svc: PenaltyTypesService) {}

  @Get()
  @UseGuards(PermissionsGuard)
  @Permissions(...PENALTY_TYPE_PERMISSIONS)
  async findAll(@Query() query: ListPenaltyTypesDto) {
    try {
      return await this.svc.findAll(query);
    } catch (error) {
      console.error('Error in penaltyType.findAll:', error);
      throw error;
    }
  }

  @Get(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...PENALTY_TYPE_PERMISSIONS)
  async findById(@Param('id') id: string) {
    return this.svc.findById(id);
  }

  @Post()
  @UseGuards(PermissionsGuard)
  @Permissions(...PENALTY_TYPE_PERMISSIONS)
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() dto: CreatePenaltyTypeDto) {
    return this.svc.create(dto);
  }

  @Put(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...PENALTY_TYPE_PERMISSIONS)
  async update(@Param('id') id: string, @Body() dto: UpdatePenaltyTypeDto) {
    return this.svc.update(id, dto);
  }

  @Delete(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...PENALTY_TYPE_PERMISSIONS)
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param('id') id: string) {
    await this.svc.delete(id);
  }
}
