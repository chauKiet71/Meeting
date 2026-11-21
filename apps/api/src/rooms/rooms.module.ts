import { Module } from '@nestjs/common';
import { InternalController, InternalKeyGuard } from './internal.controller';
import { LobbyService } from './lobby.service';
import { RoomsController } from './rooms.controller';
import { RoomsService } from './rooms.service';

@Module({
  controllers: [RoomsController, InternalController],
  providers: [RoomsService, LobbyService, InternalKeyGuard],
  exports: [RoomsService],
})
export class RoomsModule {}
