import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AdminModule } from './admin/admin.module';
import { AuthModule } from './auth/auth.module';
import { ChatModule } from './chat/chat.module';
import { AppConfig, validateEnv } from './config';
import { HealthController } from './health.controller';
import { LivekitModule } from './livekit/livekit.module';
import { PrismaModule } from './prisma/prisma.module';
import { RoomsModule } from './rooms/rooms.module';

@Global()
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    // Giới hạn mặc định: 120 request / phút / IP
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    PrismaModule,
    LivekitModule,
    AuthModule,
    RoomsModule,
    ChatModule,
    AdminModule,
  ],
  controllers: [HealthController],
  providers: [AppConfig, { provide: APP_GUARD, useClass: ThrottlerGuard }],
  exports: [AppConfig],
})
export class AppModule {}
