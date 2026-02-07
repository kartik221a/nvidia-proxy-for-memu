import { Module } from '@nestjs/common';
import { MessagesController } from './messages.controller';
import { MessagesService } from './messages.service';
import { ChatModule } from '../chat/chat.module';
import { LoggerModule } from '../logger/logger.module';

@Module({
    imports: [ChatModule, LoggerModule],
    controllers: [MessagesController],
    providers: [MessagesService],
})
export class MessagesModule { }
