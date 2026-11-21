import { Module } from '@nestjs/common';
import { RoomsModule } from '../rooms/rooms.module';
import { ChatController } from './chat.controller';
import { ChatTranslationService } from './chat-translation.service';
import { ChatService } from './chat.service';

@Module({
  imports: [RoomsModule],
  controllers: [ChatController],
  providers: [ChatService, ChatTranslationService],
})
export class ChatModule {}
