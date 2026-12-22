import {
  WebSocketGateway as WSGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import Redis from 'ioredis';
import { getPermissionVersionKey } from '../../shared/utils/permissions.util';
import type { JwtPayload } from '../auth/strategies/jwt.strategy';

const frontendOrigins = (process.env.FRONTEND_URL || 'http://localhost:5173')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

/**
 * WebSocket Gateway
 * Handles real-time communication via Socket.io
 */
@Injectable()
@WSGateway({
  cors: {
    origin: frontendOrigins.length === 1 ? frontendOrigins[0] : frontendOrigins,
    credentials: true,
  },
  transports: ['websocket', 'polling'],
})
export class WebSocketGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server!: Server;

  private logger: Logger = new Logger('WebSocketGateway');

  constructor(
    private readonly jwtService: JwtService,
    @Inject('REDIS_CLIENT') private readonly redis: Redis,
  ) {}

  afterInit(_server: Server) {
    this.logger.log('WebSocket Gateway initialized');
  }

  async handleConnection(client: Socket) {
    const authToken = client.handshake.auth?.token;
    const header = client.handshake.headers?.authorization;
    let token: string | undefined;
    if (typeof authToken === 'string' && authToken) {
      token = authToken;
    } else if (typeof header === 'string' && header) {
      token = header.startsWith('Bearer ') ? header.slice(7) : header;
    }

    if (!token) {
      this.logger.warn(`Rejected unauthenticated client: ${client.id}`);
      client.disconnect(true);
      return;
    }

    let payload: JwtPayload;
    try {
      payload = this.jwtService.verify<JwtPayload>(token);
    } catch (e) {
      this.logger.warn(`Rejected client with invalid token: ${client.id}`);
      client.disconnect(true);
      return;
    }

    let currentVer: string | null = null;
    try {
      currentVer = await this.redis.get(getPermissionVersionKey(payload.sub));
    } catch (e) {
      // Redis unavailable → fail open (token expiry still applies)
      this.logger.warn(
        `Redis unavailable during WebSocket auth for ${payload.sub}: ${e}`,
      );
    }

    if (currentVer !== null && String(payload.permVer ?? 0) !== currentVer) {
      this.logger.warn(`Rejected client with stale permission version: ${client.id}`);
      client.disconnect(true);
      return;
    }

    client.data.userId = payload.sub;
    await client.join(`user:${payload.sub}`);
    this.logger.log(`Client connected: ${client.id} (user ${payload.sub})`);
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`Client disconnected: ${client.id}`);
  }

  /**
   * Emit dashboard update event
   */
  emitDashboardUpdate() {
    this.server.emit('dashboard:updated');
  }

  /**
   * Emit transaction created event
   */
  emitTransactionCreated() {
    this.server.emit('transaction:created');
  }

  /**
   * Emit service completed event
   */
  emitServiceCompleted() {
    this.server.emit('service:completed');
  }

  /**
   * Emit event to a single user's room
   */
  emitToUser(userId: string, event: string, payload: unknown): void {
    this.server?.to(`user:${userId}`).emit(event, payload);
  }
}
