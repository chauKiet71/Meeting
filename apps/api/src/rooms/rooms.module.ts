import { Module } from '@nestjs/common';
import { LobbyService } from './lobby.service';
import { RoomsController } from './rooms.controller';
import { RoomsService } from './rooms.service';

@Module({
  controllers: [RoomsController],
  providers: [RoomsService, LobbyService],
  exports: [RoomsService],
})
export class RoomsModule {}
