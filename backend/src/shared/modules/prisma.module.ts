import { Global, Module } from '@nestjs/common';
import { PrismaService } from '../services/prisma.service';

/**
 * Global Prisma module — the ONLY PrismaService provider in the app.
 *
 * Background (IGDERP-378): PrismaService used to sit in the `providers`
 * of 45 feature modules. NestJS instantiates non-global providers once
 * per importing module, so production ran ~45 PrismaClient pools and
 * saturated Postgres max_connections=100 with idle connections —
 * every endpoint needing a fresh connection 500'd
 * ("sorry, too many clients already"). Feature modules must NOT list
 * PrismaService in `providers`; they receive the singleton from here.
 */
@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
