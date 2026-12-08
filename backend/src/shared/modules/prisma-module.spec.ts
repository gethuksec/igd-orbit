import { Test } from '@nestjs/testing';
import { MODULE_METADATA, GLOBAL_MODULE_METADATA } from '@nestjs/common/constants';
import { PrismaModule } from './prisma.module';
import { PrismaService } from '../services/prisma.service';
import { AppModule } from '../../app.module';
import { SuppliersModule } from '../../modules/suppliers/suppliers.module';
import { SuppliersController } from '../../modules/suppliers/suppliers.controller';
import { SuppliersService } from '../../modules/suppliers/suppliers.service';
import { CustomersModule } from '../../modules/customers/customers.module';
import { SalesModule } from '../../modules/sales/sales.module';

/**
 * IGDERP-378: PrismaService must be a single @Global singleton.
 * Before the fix it sat in the `providers` of 45 feature modules, so
 * production ran ~45 PrismaClient pools and saturated Postgres
 * max_connections=100 ("sorry, too many clients already") — every
 * endpoint needing a fresh connection (e.g. POST /suppliers) 500'd.
 * Feature modules must NOT list PrismaService in `providers`; they
 * receive the singleton from the global PrismaModule.
 */
describe('PrismaModule (IGDERP-378 global singleton)', () => {
  it('is decorated @Global', () => {
    expect(Reflect.getMetadata(GLOBAL_MODULE_METADATA, PrismaModule)).toBe(true);
  });

  it('provides and exports PrismaService', () => {
    const providers: unknown[] = Reflect.getMetadata(MODULE_METADATA.PROVIDERS, PrismaModule) ?? [];
    const exports: unknown[] = Reflect.getMetadata(MODULE_METADATA.EXPORTS, PrismaModule) ?? [];
    expect(providers).toContain(PrismaService);
    expect(exports).toContain(PrismaService);
  });

  it('is imported by AppModule', () => {
    const imports: unknown[] = Reflect.getMetadata(MODULE_METADATA.IMPORTS, AppModule) ?? [];
    expect(imports).toContain(PrismaModule);
  });

  it.each([
    ['SuppliersModule', SuppliersModule],
    ['CustomersModule', CustomersModule],
    ['SalesModule', SalesModule],
  ])('%s does not list PrismaService in providers', (_name, mod) => {
    const providers: unknown[] = Reflect.getMetadata(MODULE_METADATA.PROVIDERS, mod) ?? [];
    expect(providers).not.toContain(PrismaService);
  });

  it('injects the SAME instance into every consumer (one pool per app)', async () => {
    // compile() runs no lifecycle hooks, so the real PrismaService never
    // connects — this test needs no database.
    const module = await Test.createTestingModule({
      imports: [PrismaModule, SuppliersModule],
    }).compile();

    const root = module.get(PrismaService);
    const controller = module.get(SuppliersController);
    const suppliersService = module.get(SuppliersService);
    expect(root).toBeDefined();
    expect((controller as unknown as { prisma: PrismaService }).prisma).toBe(root);
    expect((suppliersService as unknown as { prisma: PrismaService }).prisma).toBe(root);

    await module.close();
  });
});
