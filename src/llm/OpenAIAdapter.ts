/**
 * OpenAIAdapter — GPT integration.
 * Supports GPT-4o, GPT-4, GPT-3.5, and future models.
 */

import OpenAI from 'openai';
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

export interface OpenAIConfig {
  apiKey: string;
  defaultModel?: string;
  baseUrl?: string;
  organization?: string;
  maxTokens?: number;
  temperature?: number;
}

const OPENAI_MODELS = [
  'gpt-4o',
  'gpt-4o-mini',
  'gpt-4-turbo',
  'gpt-4',
  'gpt-3.5-turbo',
  'o1-preview',
  'o1-mini',
];

export class OpenAIAdapter implements LLMProvider {
  readonly name = 'OpenAI';
  readonly provider = 'openai';
  readonly models = OPENAI_MODELS;
  readonly defaultModel: string;

  private client: OpenAI;
  private logger = getLogger('OpenAIAdapter');
  private config: OpenAIConfig;

  constructor(config: OpenAIConfig) {
    this.config = config;
    this.defaultModel = config.defaultModel ?? 'gpt-4o';
    this.client = new OpenAI({
      apiKey: config.apiKey,
      baseURL: config.baseUrl,
      organization: config.organization,
    });
  }

  async isAvailable(): Promise<boolean> {
    try {
      await this.client.models.list();
      return true;
    } catch {
      return false;
    }
  }

  async complete(request: LLMRequest): Promise<LLMResponse> {
    const startTime = Date.now();
    const model = request.model ?? this.defaultModel;

    this.logger.info(`OpenAI complete: model=${model}, messages=${request.messages.length}`);

    const params: OpenAI.ChatCompletionCreateParams = {
      model,
      messages: request.messages.map(m => ({
        role: m.role as OpenAI.ChatCompletionRole,
        content: m.content,
        ...(m.name && { name: m.name }),
        ...(m.toolCalls && { tool_calls: m.toolCalls }),
        ...(m.toolCallId && { tool_call_id: m.toolCallId }),
      })),
      max_tokens: request.maxTokens ?? this.config.maxTokens ?? 4096,
      temperature: request.temperature ?? this.config.temperature ?? 0.7,
      ...(request.topP && { top_p: request.topP }),
      ...(request.stopSequences && { stop: request.stopSequences }),
      ...(request.tools && { tools: this.convertTools(request.tools) }),
      ...(request.responseFormat === 'json' && { response_format: { type: 'json_object' } }),
    };

    const response = await this.client.chat.completions.create(params);
    const choice = response.choices[0];

    return {
      id: response.id,
      content: choice?.message?.content ?? '',
      model: response.model,
      provider: this.provider,
      usage: {
        promptTokens: response.usage?.prompt_tokens ?? 0,
        completionTokens: response.usage?.completion_tokens ?? 0,
        totalTokens: response.usage?.total_tokens ?? 0,
      },
      toolCalls: choice?.message?.tool_calls?.map(tc => ({
        id: tc.id,
        type: 'function' as const,
        function: {
          name: tc.function.name,
          arguments: tc.function.arguments,
        },
      })),
      finishReason: this.mapFinishReason(choice?.finish_reason),
      latencyMs: Date.now() - startTime,
      timestamp: Date.now(),
    };
  }

  async *stream(request: LLMRequest): AsyncIterable<LLMStreamChunk> {
    const model = request.model ?? this.defaultModel;

    const params: OpenAI.ChatCompletionCreateParamsStreaming = {
      model,
      messages: request.messages.map(m => ({
        role: m.role as OpenAI.ChatCompletionRole,
        content: m.content,
      })),
      max_tokens: request.maxTokens ?? this.config.maxTokens ?? 4096,
      temperature: request.temperature ?? this.config.temperature ?? 0.7,
      stream: true,
    };

    const stream = await this.client.chat.completions.create(params);

    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta;
      if (delta?.content) {
        yield {
          id: chunk.id,
          content: delta.content,
          done: false,
        };
      }
    }

    yield {
      id: '',
      content: '',
      done: true,
    };
  }

  async countTokens(messages: LLMMessage[]): Promise<number> {
    return messages.reduce((sum, m) => sum + estimateTokens(m.content), 0);
  }

  getModels(): string[] {
    return [...this.models];
  }

  private convertTools(tools: LLMToolDefinition[]): OpenAI.ChatCompletionTool[] {
    return tools.map(t => ({
      type: 'function' as const,
      function: {
        name: t.function.name,
        description: t.function.description,
        parameters: t.function.parameters as Record<string, unknown>,
      },
    }));
  }

  private mapFinishReason(reason: string | null | undefined): LLMResponse['finishReason'] {
    switch (reason) {
      case 'stop': return 'stop';
      case 'length': return 'length';
      case 'tool_calls': return 'tool_call';
      case 'content_filter': return 'content_filter';
      default: return 'stop';
    }
  }
}
