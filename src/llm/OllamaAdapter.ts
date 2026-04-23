/**
 * OllamaAdapter — Local models via Ollama.
 * Run any GGUF model locally with full privacy.
 */

import type {
  LLMProvider,
  LLMRequest,
  LLMResponse,
  LLMStreamChunk,
  LLMMessage,
} from './LLMProvider.js';
import { estimateTokens } from './LLMProvider.js';
import { getLogger } from '../core/Logger.js';

export interface OllamaConfig {
  baseUrl?: string;
  defaultModel?: string;
  maxTokens?: number;
  temperature?: number;
}

export class OllamaAdapter implements LLMProvider {
  readonly name = 'Ollama';
  readonly provider = 'ollama';
  readonly models: string[] = [];
  readonly defaultModel: string;

  private baseUrl: string;
  private logger = getLogger('OllamaAdapter');
  private config: OllamaConfig;

  constructor(config: OllamaConfig = {}) {
    this.config = config;
    this.baseUrl = config.baseUrl ?? 'http://localhost:11434';
    this.defaultModel = config.defaultModel ?? 'llama3.1';
  }

  async isAvailable(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/api/tags`);
      return response.ok;
    } catch {
      return false;
    }
  }

  async complete(request: LLMRequest): Promise<LLMResponse> {
    const startTime = Date.now();
    const model = request.model ?? this.defaultModel;
    this.logger.info(`Ollama complete: model=${model}`);

    const body = {
      model,
      messages: request.messages.map(m => ({
        role: m.role,
        content: m.content,
      })),
      stream: false,
      options: {
        num_predict: request.maxTokens ?? this.config.maxTokens ?? 4096,
        temperature: request.temperature ?? this.config.temperature ?? 0.7,
        ...(request.topP && { top_p: request.topP }),
        ...(request.stopSequences && { stop: request.stopSequences }),
      },
    };

    const response = await fetch(`${this.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      throw new Error(`Ollama error: ${response.status} ${response.statusText}`);
    }

    const data = await response.json() as {
      message: { content: string };
      model: string;
      prompt_eval_count: number;
      eval_count: number;
      done_reason: string;
    };

    return {
      id: `ollama-${Date.now()}`,
      content: data.message.content,
      model: data.model,
      provider: this.provider,
      usage: {
        promptTokens: data.prompt_eval_count ?? 0,
        completionTokens: data.eval_count ?? 0,
        totalTokens: (data.prompt_eval_count ?? 0) + (data.eval_count ?? 0),
      },
      finishReason: data.done_reason === 'length' ? 'length' : 'stop',
      latencyMs: Date.now() - startTime,
      timestamp: Date.now(),
    };
  }

  async *stream(request: LLMRequest): AsyncIterable<LLMStreamChunk> {
    const model = request.model ?? this.defaultModel;

    const body = {
      model,
      messages: request.messages.map(m => ({
        role: m.role,
        content: m.content,
      })),
      stream: true,
    };

    const response = await fetch(`${this.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      throw new Error(`Ollama stream error: ${response.status}`);
    }

    const reader = response.body?.getReader();
    if (!reader) throw new Error('No response body');

    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const data = JSON.parse(line) as { message: { content: string }; done: boolean };
          if (data.message?.content) {
            yield { id: `ollama-stream-${Date.now()}`, content: data.message.content, done: false };
          }
          if (data.done) {
            yield { id: '', content: '', done: true };
            return;
          }
        } catch {
          // Skip malformed JSON lines
        }
      }
    }
  }

  async countTokens(messages: LLMMessage[]): Promise<number> {
    return messages.reduce((sum, m) => sum + estimateTokens(m.content), 0);
  }

  getModels(): string[] {
    return [...this.models];
  }

  /** Fetch available models from Ollama */
  async fetchModels(): Promise<string[]> {
    try {
      const response = await fetch(`${this.baseUrl}/api/tags`);
      const data = await response.json() as { models: { name: string }[] };
      this.models.splice(0, this.models.length, ...data.models.map(m => m.name));
      return [...this.models];
    } catch {
      return [];
    }
  }
}
