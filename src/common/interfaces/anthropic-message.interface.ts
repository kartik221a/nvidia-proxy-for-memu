// Anthropic Messages API interfaces

export interface AnthropicContentBlock {
    type: 'text' | 'image';
    text?: string;
    source?: {
        type: 'base64';
        media_type: string;
        data: string;
    };
}

export interface AnthropicMessage {
    role: 'user' | 'assistant';
    content: string | AnthropicContentBlock[];
}

export interface AnthropicMessageRequest {
    model: string;
    messages: AnthropicMessage[];
    system?: string;
    max_tokens: number;
    stream?: boolean;
    temperature?: number;
    top_p?: number;
    stop_sequences?: string[];
}

export interface AnthropicMessageResponse {
    id: string;
    type: 'message';
    role: 'assistant';
    content: AnthropicContentBlock[];
    model: string;
    stop_reason: 'end_turn' | 'max_tokens' | 'stop_sequence' | null;
    stop_sequence: string | null;
    usage: {
        input_tokens: number;
        output_tokens: number;
    };
}

export interface AnthropicStreamEvent {
    type: 'message_start' | 'content_block_start' | 'content_block_delta' | 'content_block_stop' | 'message_delta' | 'message_stop';
    message?: AnthropicMessageResponse;
    index?: number;
    content_block?: AnthropicContentBlock;
    delta?: {
        type?: 'text_delta';
        text?: string;
        stop_reason?: string;
        stop_sequence?: string | null;
    };
    usage?: {
        output_tokens: number;
    };
}
