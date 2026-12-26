import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators';
import { NotificationsService } from './notifications.service';
import {
  ListDeliveryLogsQueryDto,
  ListNotificationsQueryDto,
  SubscribePushDto,
  UnsubscribePushDto,
  UpdateNotificationPreferencesDto,
  UpdateNotificationRuleDto,
} from './dto';

const ADMIN_NOTIFICATION_PERMISSIONS = ['admin.general.notifications.view'] as const;

@Controller('notifications')
@UseGuards(JwtAuthGuard)
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  // ── Static routes (must stay before parameterized :id routes) ──

  @Get()
  listForUser(@Request() req: any, @Query() query: ListNotificationsQueryDto) {
    return this.notificationsService.listForUser(req.user?.id, query);
  }

  @Get('unread-count')
  getUnreadCount(@Request() req: any) {
    return this.notificationsService.getUnreadCount(req.user?.id);
  }

  @Patch('read-all')
  markAllAsRead(@Request() req: any) {
    return this.notificationsService.markAllAsRead(req.user?.id);
  }

  @Get('preferences')
  getPreferences(@Request() req: any) {
    return this.notificationsService.getPreferences(req.user?.id);
  }

  @Put('preferences')
  updatePreferences(
    @Request() req: any,
    @Body() dto: UpdateNotificationPreferencesDto,
  ) {
    return this.notificationsService.updatePreferences(req.user?.id, dto);
  }

  @Patch('preferences')
  patchPreferences(
    @Request() req: any,
    @Body() dto: UpdateNotificationPreferencesDto,
  ) {
    return this.notificationsService.updatePreferences(req.user?.id, dto);
  }

  @Post('test')
  sendTest(@Request() req: any) {
    return this.notificationsService.sendTest(req.user?.id);
  }

  @Get('push/vapid-public-key')
  getVapidPublicKey() {
    return this.notificationsService.getVapidPublicKey();
  }

  @Post('push/subscribe')
  subscribePush(@Request() req: any, @Body() dto: SubscribePushDto) {
    return this.notificationsService.subscribePush(req.user?.id, dto);
  }

  @Delete('push/subscribe')
  unsubscribePush(@Request() req: any, @Body() dto: UnsubscribePushDto) {
    return this.notificationsService.unsubscribePush(req.user?.id, dto?.endpoint);
  }

  // ── Admin routes ──

  @Get('rules')
  @UseGuards(PermissionsGuard)
  @Permissions(...ADMIN_NOTIFICATION_PERMISSIONS)
  listRules() {
    return this.notificationsService.listRules();
  }

  @Put('rules/:eventType')
  @UseGuards(PermissionsGuard)
  @Permissions(...ADMIN_NOTIFICATION_PERMISSIONS)
  updateRulePut(
    @Param('eventType') eventType: string,
    @Body() dto: UpdateNotificationRuleDto,
    @Request() req: any,
  ) {
    return this.notificationsService.updateRule(eventType, dto, req.user?.id);
  }

  @Patch('rules/:eventType')
  @UseGuards(PermissionsGuard)
  @Permissions(...ADMIN_NOTIFICATION_PERMISSIONS)
  updateRulePatch(
    @Param('eventType') eventType: string,
    @Body() dto: UpdateNotificationRuleDto,
    @Request() req: any,
  ) {
    return this.notificationsService.updateRule(eventType, dto, req.user?.id);
  }

  @Get('delivery-logs')
  @UseGuards(PermissionsGuard)
  @Permissions(...ADMIN_NOTIFICATION_PERMISSIONS)
  listDeliveryLogs(@Query() query: ListDeliveryLogsQueryDto) {
    return this.notificationsService.listDeliveryLogs(query);
  }

  @Get('channel-status')
  @UseGuards(PermissionsGuard)
  @Permissions(...ADMIN_NOTIFICATION_PERMISSIONS)
  getChannelStatus() {
    return this.notificationsService.getChannelStatus();
  }

  @Get('channels/status')
  @UseGuards(PermissionsGuard)
  @Permissions(...ADMIN_NOTIFICATION_PERMISSIONS)
  getChannelsStatus() {
    return this.notificationsService.getChannelStatus();
  }

  // ── Parameterized routes ──

  @Patch(':id/read')
  markAsRead(@Request() req: any, @Param('id') id: string) {
    return this.notificationsService.markAsRead(req.user?.id, id);
  }
}
