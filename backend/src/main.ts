import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { json, urlencoded } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { GlobalExceptionFilter } from './common/filters/http-exception.filter';
import { AppLogger } from './common/logger/app-logger.service';

async function bootstrap() {
  const isProd = process.env.NODE_ENV === 'production';

  if (isProd) {
    const jwtSecret = process.env.JWT_SECRET?.trim();
    if (!jwtSecret || jwtSecret.length < 32) {
      throw new Error('JWT_SECRET must be set (>= 32 chars) in production.');
    }
    const internalSecret = process.env.INTERNAL_AUTH_SECRET?.trim();
    if (!internalSecret || internalSecret.length < 32) {
      throw new Error('INTERNAL_AUTH_SECRET must be set (>= 32 chars) in production.');
    }
  }

  const app = await NestFactory.create(AppModule);
  const logger = app.get(AppLogger);

  app.use(helmet());
  app.setGlobalPrefix('api');

  app.use(json({ limit: '2mb' }));
  app.use(urlencoded({ extended: true, limit: '2mb' }));

  const corsOrigins = (process.env.CORS_ORIGINS || process.env.FRONTEND_URL || 'http://localhost:3000')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.enableCors({
    origin: corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Internal-Auth-Secret'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: false,
    }),
  );

  app.useGlobalFilters(new GlobalExceptionFilter(logger));

  if (!isProd) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Graa AI Backend API')
      .setDescription('NestJS MVC backend for Graa AI with PostgreSQL/pgvector RAG and Python embedding microservice.')
      .setVersion('1.0.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document);
  }

  const port = Number(process.env.PORT || 4000);
  await app.listen(port, '0.0.0.0');
  logger.info(
    'BOOTSTRAP',
    `Graa AI NestJS MVC backend listening on http://localhost:${port}/api${isProd ? '' : ' (Swagger: /docs)'}`,
  );
}

bootstrap();
