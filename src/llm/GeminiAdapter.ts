/**
 * GeminiAdapter — Google Gemini integration.
 * Supports Gemini Pro, Ultra, and Flash models.
 */

import { GoogleGenerativeAI } from '@google/generative-ai';
import type {
  LLMProvider,
  LLMRequest,
  LLMResponse,
  LLMStreamChunk,
  LLMMessage,
} from './LLMProvider.js';
import { estimateTokens } from './LLMProvider.js';
import { getLogger } from '../core/Logger.js';

export interface GeminiConfig {
  apiKey: string;
  defaultModel?: string;
  maxTokens?: number;
  temperature?: number;
}

const GEMINI_MODELS = [
  'gemini-2.0-flash',
  'gemini-1.5-pro',
  'gemini-1.5-flash',
  'gemini-1.0-pro',
];

export class GeminiAdapter implements LLMProvider {
  readonly name = 'Gemini';
  readonly provider = 'google';
  readonly models = GEMINI_MODELS;
  readonly defaultModel: string;

  private genAI: GoogleGenerativeAI;
  private logger = getLogger('GeminiAdapter');
  private config: GeminiConfig;

  constructor(config: GeminiConfig) {
    this.config = config;
    this.defaultModel = config.defaultModel ?? 'gemini-2.0-flash';
    this.genAI = new GoogleGenerativeAI(config.apiKey);
  }

  async isAvailable(): Promise<boolean> {
    try {
      const model = this.genAI.getGenerativeModel({ model: this.defaultModel });
      await model.generateContent('ping');
      return true;
    } catch {
      return false;
    }
  }

  async complete(request: LLMRequest): Promise<LLMResponse> {
    const startTime = Date.now();
    const model = request.model ?? this.defaultModel;
    this.logger.info(`Gemini complete: model=${model}`);

    const geminiModel = this.genAI.getGenerativeModel({
      model,
      generationConfig: {
        maxOutputTokens: request.maxTokens ?? this.config.maxTokens ?? 4096,
        temperature: request.temperature ?? this.config.temperature ?? 0.7,
        ...(request.topP && { topP: request.topP }),
        ...(request.stopSequences && { stopSequences: request.stopSequences }),
      },
    });

    const history = this.convertMessages(request.messages);
    const systemInstruction = request.systemPrompt ?? request.messages.find(m => m.role === 'system')?.content;

    const chat = geminiModel.startChat({
      history: history.history,
      ...(systemInstruction && { systemInstruction }),
    });

    const result = await chat.sendMessage(history.lastMessage);
    const response = result.response;

    return {
      id: `gemini-${Date.now()}`,
      content: response.text(),
      model,
      provider: this.provider,
      usage: {
        promptTokens: response.usageMetadata?.promptTokenCount ?? 0,
        completionTokens: response.usageMetadata?.candidatesTokenCount ?? 0,
        totalTokens: response.usageMetadata?.totalTokenCount ?? 0,
      },
      finishReason: this.mapFinishReason(response.candidates?.[0]?.finishReason),
      latencyMs: Date.now() - startTime,
      timestamp: Date.now(),
    };
  }

  async *stream(request: LLMRequest): AsyncIterable<LLMStreamChunk> {
    const model = request.model ?? this.defaultModel;
    const geminiModel = this.genAI.getGenerativeModel({ model });

    const history = this.convertMessages(request.messages);
    const chat = geminiModel.startChat({ history: history.history });
    const result = await chat.sendMessageStream(history.lastMessage);

    for await (const chunk of result.stream) {
      const text = chunk.text();
      if (text) {
        yield { id: `gemini-stream-${Date.now()}`, content: text, done: false };
      }
    }
    yield { id: '', content: '', done: true };
  }

  async countTokens(messages: LLMMessage[]): Promise<number> {
    return messages.reduce((sum, m) => sum + estimateTokens(m.content), 0);
  }

  getModels(): string[] {
    return [...this.models];
  }

  private convertMessages(messages: LLMMessage[]): { history: { role: string; parts: string }[]; lastMessage: string } {
    const nonSystem = messages.filter(m => m.role !== 'system');
    const history = nonSystem.slice(0, -1).map(m => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: m.content,
    }));
    const lastMessage = nonSystem[nonSystem.length - 1]?.content ?? '';
    return { history, lastMessage };
  }

  private mapFinishReason(reason: string | undefined): LLMResponse['finishReason'] {
    switch (reason) {
      case 'STOP': return 'stop';
      case 'MAX_TOKENS': return 'length';
      case 'SAFETY': return 'content_filter';
      case 'RECITATION': return 'content_filter';
      default: return 'stop';
    }
  }
}
