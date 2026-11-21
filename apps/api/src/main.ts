import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { AppConfig } from './config';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(AppConfig);

  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.enableCors({ origin: config.webOrigins, credentials: true });
  app.enableShutdownHooks();

  await app.listen(config.port);
  Logger.log(`API chạy tại http://localhost:${config.port}/api`, 'Bootstrap');
}

void bootstrap();
