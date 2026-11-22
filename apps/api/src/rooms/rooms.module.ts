import { Module } from '@nestjs/common';
import { LobbyService } from './lobby.service';
import { RoomsController } from './rooms.controller';
import { RoomsService } from './rooms.service';
import { TranslationQuotaService } from './translation-quota.service';

@Module({
  controllers: [RoomsController],
  providers: [RoomsService, LobbyService, TranslationQuotaService],
  exports: [RoomsService],
})
export class RoomsModule {}
