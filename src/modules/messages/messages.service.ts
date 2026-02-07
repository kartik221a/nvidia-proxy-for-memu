import { Injectable } from '@nestjs/common';
import { Observable, Subject } from 'rxjs';
import { ChatService } from '../chat/chat.service';
import { LoggerService } from '../logger/logger.service';
import {
    AnthropicMessageRequest,
    AnthropicMessageResponse,
    AnthropicStreamEvent,
    AnthropicContentBlock,
} from '../../common/interfaces/anthropic-message.interface';
import { ChatMessage, ChatCompletionRequest } from '../../common/interfaces/chat-completion.interface';

import { ConfigService } from '@nestjs/config';
import { MODELS } from '../../config/models.config';

@Injectable()
export class MessagesService {
    constructor(
        private readonly chatService: ChatService,
        private readonly logger: LoggerService,
        private readonly configService: ConfigService,
    ) { }

    private _resolveModel(requestedModel: string): string {
        const modelExists = MODELS.some(m => m.id === requestedModel);
        if (modelExists) {
            return requestedModel;
        }

        const defaultModel = this.configService.get<string>('nvidia.defaultModel');
        if (defaultModel) {
            this.logger.warn(`Model '${requestedModel}' not found. Using default model: '${defaultModel}'`, 'MessagesService');
            return defaultModel;
        }

        return requestedModel;
    }

    /**
     * Convert Anthropic message format to OpenAI format
     */
    private convertToOpenAIFormat(request: AnthropicMessageRequest): ChatCompletionRequest {
        const messages: ChatMessage[] = [];

        // Add system message if present
        if (request.system) {
            messages.push({
                role: 'system',
                content: request.system,
            });
        }

        // Convert Anthropic messages to OpenAI format
        for (const msg of request.messages) {
            let content: string | any[];

            if (typeof msg.content === 'string') {
                content = msg.content;
            } else {
                // Convert content blocks
                content = msg.content.map(block => {
                    if (block.type === 'text') {
                        return { type: 'text', text: block.text };
                    } else if (block.type === 'image' && block.source) {
                        return {
                            type: 'image_url',
                            image_url: {
                                url: `data:${block.source.media_type};base64,${block.source.data}`,
                            },
                        };
                    }
                    return { type: 'text', text: '' };
                });
            }

            messages.push({
                role: msg.role,
                content,
            });
        }

        return {
            model: request.model,
            messages,
            max_tokens: request.max_tokens,
            stream: request.stream,
            temperature: request.temperature,
            top_p: request.top_p,
            stop: request.stop_sequences,
        };
    }

    /**
     * Convert OpenAI response to Anthropic format
     */
    private convertToAnthropicFormat(openaiResponse: any, model: string): AnthropicMessageResponse {
        const content: AnthropicContentBlock[] = [];
        const message = openaiResponse.choices?.[0]?.message;

        if (message?.content) {
            content.push({
                type: 'text',
                text: typeof message.content === 'string'
                    ? message.content
                    : JSON.stringify(message.content),
            });
        }

        // Map finish reason to stop reason
        let stopReason: 'end_turn' | 'max_tokens' | 'stop_sequence' | null = null;
        const finishReason = openaiResponse.choices?.[0]?.finish_reason;
        if (finishReason === 'stop') {
            stopReason = 'end_turn';
        } else if (finishReason === 'length') {
            stopReason = 'max_tokens';
        }

        return {
            id: openaiResponse.id || `msg_${Date.now()}`,
            type: 'message',
            role: 'assistant',
            content,
            model,
            stop_reason: stopReason,
            stop_sequence: null,
            usage: {
                input_tokens: openaiResponse.usage?.prompt_tokens || 0,
                output_tokens: openaiResponse.usage?.completion_tokens || 0,
            },
        };
    }

    /**
     * Create a non-streaming message completion
     */
    async createMessage(request: AnthropicMessageRequest): Promise<AnthropicMessageResponse> {
        const model = this._resolveModel(request.model);
        this.logger.log(`Converting Anthropic request to OpenAI format for model: ${model}`, 'MessagesService');

        const openaiRequest = this.convertToOpenAIFormat({ ...request, model, stream: false });
        const response = await this.chatService.createCompletion(openaiRequest);

        return this.convertToAnthropicFormat(response, model);
    }

    /**
     * Create a streaming message completion
     */
    async createStreamingMessage(request: AnthropicMessageRequest): Promise<Observable<AnthropicStreamEvent>> {
        const model = this._resolveModel(request.model);
        this.logger.log(`Creating streaming Anthropic response for model: ${model}`, 'MessagesService');

        const subject = new Subject<AnthropicStreamEvent>();

        const openaiRequest = this.convertToOpenAIFormat({ ...request, model, stream: true });
        const stream = await this.chatService.createStreamingCompletion(openaiRequest);

        // Emit message_start event
        const messageId = `msg_${Date.now()}`;
        subject.next({
            type: 'message_start',
            message: {
                id: messageId,
                type: 'message',
                role: 'assistant',
                content: [],
                model: model,
                stop_reason: null,
                stop_sequence: null,
                usage: { input_tokens: 0, output_tokens: 0 },
            },
        });

        // Emit content_block_start
        subject.next({
            type: 'content_block_start',
            index: 0,
            content_block: { type: 'text', text: '' },
        });

        let outputTokens = 0;

        stream.subscribe({
            next: (chunk) => {
                const delta = chunk.choices?.[0]?.delta;
                if (delta?.content) {
                    outputTokens++;
                    const contentText = Array.isArray(delta.content)
                        ? delta.content.map(c => c.text || '').join('')
                        : delta.content;

                    subject.next({
                        type: 'content_block_delta',
                        index: 0,
                        delta: {
                            type: 'text_delta',
                            text: contentText,
                        },
                    });
                }
            },
            error: (err) => {
                this.logger.error(`Streaming error: ${err.message}`, err.stack, 'MessagesService');
                subject.error(err);
            },
            complete: () => {
                // Emit content_block_stop
                subject.next({
                    type: 'content_block_stop',
                    index: 0,
                });

                // Emit message_delta with stop_reason
                subject.next({
                    type: 'message_delta',
                    delta: {
                        stop_reason: 'end_turn',
                        stop_sequence: null,
                    },
                    usage: { output_tokens: outputTokens },
                });

                // Emit message_stop
                subject.next({ type: 'message_stop' });

                subject.complete();
            },
        });

        return subject.asObservable();
    }
}
