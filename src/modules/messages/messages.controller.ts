import { Controller, Post, Body, Res, HttpStatus } from '@nestjs/common';
import { Response } from 'express';
import { MessagesService } from './messages.service';
import { AnthropicMessageRequest } from '../../common/interfaces/anthropic-message.interface';
import { LoggerService } from '../logger/logger.service';

@Controller()
export class MessagesController {
    constructor(
        private readonly messagesService: MessagesService,
        private readonly logger: LoggerService,
    ) { }

    @Post('v1/messages')
    async createMessage(
        @Body() body: AnthropicMessageRequest,
        @Res() res: Response,
    ) {
        this.logger.log(`Received Anthropic message request for model: ${body.model}`, 'MessagesController');

        try {
            if (body.stream) {
                res.setHeader('Content-Type', 'text/event-stream');
                res.setHeader('Cache-Control', 'no-cache');
                res.setHeader('Connection', 'keep-alive');

                const stream = await this.messagesService.createStreamingMessage(body);

                stream.subscribe({
                    next: (event) => {
                        res.write(`event: ${event.type}\n`);
                        res.write(`data: ${JSON.stringify(event)}\n\n`);
                    },
                    error: (err) => {
                        this.logger.error(`Streaming error: ${err.message}`, err.stack, 'MessagesController');
                        res.write(`event: error\n`);
                        res.write(`data: ${JSON.stringify({ type: 'error', error: { message: err.message } })}\n\n`);
                        res.end();
                    },
                    complete: () => {
                        res.end();
                    },
                });
            } else {
                const response = await this.messagesService.createMessage(body);
                return res.status(HttpStatus.OK).json(response);
            }
        } catch (error) {
            this.logger.error(`Message creation failed: ${error.message}`, error.stack, 'MessagesController');
            return res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
                type: 'error',
                error: {
                    type: 'api_error',
                    message: error.message,
                },
            });
        }
    }
}
