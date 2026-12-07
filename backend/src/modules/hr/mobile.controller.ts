import { Controller, Get, Param, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { MobileDetailService } from './services/mobile-detail.service';

interface ExpressRequest extends Request {
  user: { id: string; roles: string[] };
}

/** IGDERP-373: normalized mobile request detail for Detail Pengajuan + Detail Approval. */
@Controller('mobile')
@UseGuards(JwtAuthGuard)
export class MobileController {
  constructor(private readonly mobileDetail: MobileDetailService) {}

  @Get('requests/:kind/:id')
  async requestDetail(
    @Request() req: ExpressRequest,
    @Param('kind') kind: string,
    @Param('id') id: string,
  ) {
    return this.mobileDetail.detail(kind, id, req.user.id, req.user.roles ?? []);
  }
}
