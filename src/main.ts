import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ConfigService } from '@nestjs/config';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import { parseCorsOrigins } from './common/utils/cors.util';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const configService = app.get(ConfigService);

  const config = new DocumentBuilder()
    .setTitle('HR Management API')
    .setDescription(
      'REST API for managing users, employees, departments, time entries, and authentication.',
    )
    .setVersion('1.0')
    .addBearerAuth() // for JWT auth in Swagger UI
    .addTag('Authentication', 'Authentication & authorization')
    .addTag('Users', 'User CRUD')
    .addTag('Departments', 'Operations related to departments')
    .addTag('Employees', 'Operations related to employee records')
    .addTag('Time Entries', 'Operations related to time entries')
    .build();

  const documentFactory = () => SwaggerModule.createDocument(app, config);
  // Swagger UI is a development/qa tool: it enumerates the whole API, so it
  // is not served in production deployments.
  if (
    (configService.get<string>('NODE_ENV') ?? 'development') !== 'production'
  ) {
    SwaggerModule.setup('api', app, documentFactory);
  }

  // Baseline security headers (X-Content-Type-Options, X-Frame-Options, etc.).
  app.use(helmet());

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  // Enable CORS from environment variables.
  // CORS_ORIGIN accepts a single origin or a comma-separated allow-list.
  // Note: CORS_ORIGIN cannot be '*' when CORS_CREDENTIALS is true.
  app.enableCors({
    origin: parseCorsOrigins(configService.get<string>('CORS_ORIGIN')),
    methods: configService.get<string>('CORS_METHODS'),
    allowedHeaders: configService.get<string>('CORS_ALLOWED_HEADERS'),
    credentials: configService.get<boolean>('CORS_CREDENTIALS'),
    maxAge: configService.get<number>('CORS_MAX_AGE'),
  });

  const port = configService.get<number>('PORT') ?? 3000;
  await app.listen(port);
  console.log(`Application is running on: http://localhost:${port}`);
}

void bootstrap();
