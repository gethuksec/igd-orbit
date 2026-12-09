import { NestFactory } from '@nestjs/core';
import { ValidationPipe, BadRequestException } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';

/**
 * Bootstrap the NestJS application
 */
async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: ['error', 'warn', 'log', 'debug', 'verbose'],
    // Body parsers are registered explicitly below so their limits are
    // deterministic (the default 100kb json limit broke every import batch).
    bodyParser: false,
  });

  // IGDERP-254: no static /uploads serve — private files go through
  // signed GET /api/v1/files/:kind/:id (FilesController), static URLs were
  // unauthenticated. StorageService creates dirs on demand.

  // Enable CORS for frontend. FRONTEND_URL accepts a comma-separated list
  // (Opt-1 multi-host: main + employee/pos/sr subdomains). Single value
  // behaves exactly as before.
  const frontendOrigins = (process.env.FRONTEND_URL || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  app.enableCors({
    origin: frontendOrigins.length === 1 ? frontendOrigins[0] : frontendOrigins,
    credentials: true,
  });

  // Global API prefix
  app.setGlobalPrefix('api/v1');

  // JSON body limit: the default 100kb is far too small for the chunked
  // import/confirm endpoints (50 product rows ≈ 150–400kb with member
  // pricing/warranty/stocks objects) — every batch died with
  // "request entity too large". 10mb covers a 50-row chunk even with long
  // names; larger files still go through nginx's client_max_body_size.
  app.useBodyParser('json', { limit: '10mb' });
  app.useBodyParser('urlencoded', { limit: '10mb', extended: true });

  // Global ValidationPipe with transform enabled
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true, // Automatically transform payloads to DTO instances
      transformOptions: {
        enableImplicitConversion: true, // Enable implicit type conversion
      },
      whitelist: true, // Strip properties that don't have decorators
      forbidNonWhitelisted: false, // Don't throw error for non-whitelisted properties
      // Join multiple validation messages into one readable string instead of
      // an array (React renders arrays concatenated — "requiredmust be a string")
      exceptionFactory: (errors) => {
        // Flatten nested (children) errors too — otherwise failures inside
        // parts[]/completenessItems[] surface as a bare "Validation failed".
        const flat: string[] = [];
        const walk = (list: any[], prefix: string) => {
          for (const e of list) {
            const path = prefix ? `${prefix}.${e.property}` : String(e.property);
            for (const msg of Object.values(e.constraints || {})) flat.push(`${path}: ${msg}`);
            if (e.children?.length) walk(e.children, path);
          }
        };
        walk(errors as any[], '');
        const messages = flat.join(', ');
        return new BadRequestException(messages || 'Validation failed');
      },
    }),
  );

  // Global exception filter for better error logging
  app.useGlobalFilters(new HttpExceptionFilter());

  const port = process.env.PORT || 3000;
  await app.listen(port);

  console.log(`🚀 Application is running on: http://localhost:${port}/api/v1`);
}

bootstrap().catch((error) => {
  console.error('❌ Error starting application:', error);
  process.exit(1);
});
