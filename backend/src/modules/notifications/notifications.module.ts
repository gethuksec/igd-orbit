import { Global, Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { PrismaModule } from '../../shared/modules/prisma.module';
import { WebSocketModule } from '../websocket/websocket.module';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { RecipientResolverService } from './recipient-resolver.service';
import { WebPushChannel } from './channels/web-push.channel';
import { EmailChannel } from './channels/email.channel';
import { NotificationsProcessor } from './channels/notifications.processor';
import { NotificationsScheduler } from './notifications.scheduler';

@Global()
@Module({
  imports: [
    PrismaModule,
    WebSocketModule,
    BullModule.registerQueue({ name: 'notifications' }),
  ],
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    RecipientResolverService,
    WebPushChannel,
    EmailChannel,
    NotificationsProcessor,
    NotificationsScheduler,
  ],
  exports: [NotificationsService, RecipientResolverService],
})
export class NotificationsModule {}
