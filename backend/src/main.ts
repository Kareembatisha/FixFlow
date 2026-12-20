import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ConfigService } from '@nestjs/config';
import { configureApp } from './app.setup';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  configureApp(app);

  const configService = app.get(ConfigService);

  // Swagger UI: http://localhost:<port>/api/docs (disabled in production)
  if (configService.get<string>('app.environment') !== 'production') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('FixFlow API')
      .setDescription('FixFlow backend API documentation')
      .setVersion('1.0')
      .addBearerAuth(
        { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        'access-token',
      )
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document, {
      swaggerOptions: { persistAuthorization: true },
    });
  }

  const port = configService.getOrThrow<number>('app.port');
  await app.listen(port);
}
bootstrap();
