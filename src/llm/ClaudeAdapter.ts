/**
 * ClaudeAdapter — Anthropic Claude integration.
 * Supports Claude 3.5 Sonnet, Opus, Haiku, and future models.
 */

import Anthropic from '@anthropic-ai/sdk';
import type {
  LLMProvider,
  LLMRequest,
  LLMResponse,
  LLMStreamChunk,
  LLMMessage,
  LLMToolCall,
  LLMToolDefinition,
} from './LLMProvider.js';
import { estimateTokens } from './LLMProvider.js';
import { getLogger } from '../core/Logger.js';

export interface ClaudeConfig {
  apiKey: string;
  defaultModel?: string;
  baseUrl?: string;
  maxTokens?: number;
  temperature?: number;
}

const CLAUDE_MODELS = [
  'claude-sonnet-4-20250514',
  'claude-3-5-sonnet-20241022',
  'claude-3-5-haiku-20241022',
  'claude-3-opus-20240229',
  'claude-3-haiku-20240307',
];

export class ClaudeAdapter implements LLMProvider {
  readonly name = 'Claude';
  readonly provider = 'anthropic';
  readonly models = CLAUDE_MODELS;
  readonly defaultModel: string;

  private client: Anthropic;
  private logger = getLogger('ClaudeAdapter');
  private config: ClaudeConfig;

  constructor(config: ClaudeConfig) {
    this.config = config;
    this.defaultModel = config.defaultModel ?? 'claude-sonnet-4-20250514';
    this.client = new Anthropic({
      apiKey: config.apiKey,
      baseURL: config.baseUrl,
    });
  }

  async isAvailable(): Promise<boolean> {
    try {
      await this.client.messages.create({
        model: this.defaultModel,
        max_tokens: 1,
        messages: [{ role: 'user', content: 'ping' }],
      });
      return true;
    } catch {
      return false;
    }
  }

  async complete(request: LLMRequest): Promise<LLMResponse> {
    const startTime = Date.now();
    const model = request.model ?? this.defaultModel;

    this.logger.info(`Claude complete: model=${model}, messages=${request.messages.length}`);

    const anthropicMessages = this.convertMessages(request.messages);
    const systemPrompt = request.systemPrompt ?? request.messages.find(m => m.role === 'system')?.content;

    const params: Anthropic.MessageCreateParams = {
      model,
      max_tokens: request.maxTokens ?? this.config.maxTokens ?? 4096,
      temperature: request.temperature ?? this.config.temperature ?? 0.7,
      ...(request.topP && { top_p: request.topP }),
      ...(request.stopSequences && { stop_sequences: request.stopSequences }),
      ...(systemPrompt && { system: systemPrompt }),
      messages: anthropicMessages,
      ...(request.tools && { tools: this.convertTools(request.tools) }),
    };

    const response = await this.client.messages.create(params);

    const content = response.content
      .filter(block => block.type === 'text')
      .map(block => block.text)
      .join('');

    const toolCalls: LLMToolCall[] = response.content
      .filter(block => block.type === 'tool_use')
      .map(block => ({
        id: block.id,
        type: 'function' as const,
        function: {
          name: block.name,
          arguments: JSON.stringify(block.input),
        },
      }));

    return {
      id: response.id,
      content,
      model: response.model,
      provider: this.provider,
      usage: {
        promptTokens: response.usage.input_tokens,
        completionTokens: response.usage.output_tokens,
        totalTokens: response.usage.input_tokens + response.usage.output_tokens,
      },
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
      finishReason: this.mapStopReason(response.stop_reason),
      latencyMs: Date.now() - startTime,
      timestamp: Date.now(),
    };
  }

  async *stream(request: LLMRequest): AsyncIterable<LLMStreamChunk> {
    const model = request.model ?? this.defaultModel;
    const anthropicMessages = this.convertMessages(request.messages);
    const systemPrompt = request.systemPrompt ?? request.messages.find(m => m.role === 'system')?.content;

    const params: Anthropic.MessageCreateParamsStreaming = {
      model,
      max_tokens: request.maxTokens ?? this.config.maxTokens ?? 4096,
      temperature: request.temperature ?? this.config.temperature ?? 0.7,
      ...(systemPrompt && { system: systemPrompt }),
      messages: anthropicMessages,
    };

    const stream = this.client.messages.stream(params);

    let messageId = '';
    for await (const event of stream) {
      if (event.type === 'message_start') {
        messageId = event.message.id;
      }
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        yield {
          id: messageId,
          content: event.delta.text,
          done: false,
        };
      }
    }

    yield {
      id: messageId,
      content: '',
      done: true,
      usage: { promptTokens: 0, completionTokens: 0 },
    };
  }

  async countTokens(messages: LLMMessage[]): Promise<number> {
    return messages.reduce((sum, m) => sum + estimateTokens(m.content), 0);
  }

  getModels(): string[] {
    return [...this.models];
  }

  private convertMessages(messages: LLMMessage[]): Anthropic.MessageParam[] {
    return messages
      .filter(m => m.role !== 'system')
      .map(m => ({
        role: m.role === 'assistant' ? 'assistant' : 'user' as const,
        content: m.content,
      }));
  }

  private convertTools(tools: LLMToolDefinition[]): Anthropic.Tool[] {
    return tools.map(t => ({
      name: t.function.name,
      description: t.function.description,
      input_schema: t.function.parameters as Anthropic.Tool.InputSchema,
    }));
  }

  private mapStopReason(reason: string | null): LLMResponse['finishReason'] {
    switch (reason) {
      case 'end_turn': return 'stop';
      case 'max_tokens': return 'length';
      case 'tool_use': return 'tool_call';
      case 'stop_sequence': return 'stop';
      default: return 'stop';
    }
  }
}
