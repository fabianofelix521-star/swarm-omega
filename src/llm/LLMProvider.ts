/**
 * LLMProvider — Unified interface for all LLMs.
 * Every adapter implements this contract.
 */

export interface LLMMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  name?: string;
  toolCallId?: string;
  toolCalls?: LLMToolCall[];
}

export interface LLMToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface LLMToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface LLMRequest {
  messages: LLMMessage[];
  model?: string;
  maxTokens?: number;
  temperature?: number;
  topP?: number;
  stopSequences?: string[];
  tools?: LLMToolDefinition[];
  responseFormat?: 'text' | 'json';
  systemPrompt?: string;
}

export interface LLMResponse {
  id: string;
  content: string;
  model: string;
  provider: string;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  toolCalls?: LLMToolCall[];
  finishReason: 'stop' | 'length' | 'tool_call' | 'content_filter';
  latencyMs: number;
  timestamp: number;
}

export interface LLMStreamChunk {
  id: string;
  content: string;
  done: boolean;
  toolCalls?: LLMToolCall[];
  usage?: {
    promptTokens: number;
    completionTokens: number;
  };
}

export interface LLMProvider {
  readonly name: string;
  readonly provider: string;
  readonly models: string[];
  readonly defaultModel: string;

  /** Check if the provider is available */
  isAvailable(): Promise<boolean>;

  /** Send a chat completion request */
  complete(request: LLMRequest): Promise<LLMResponse>;

  /** Stream a chat completion */
  stream(request: LLMRequest): AsyncIterable<LLMStreamChunk>;

  /** Count tokens for a message list */
  countTokens(messages: LLMMessage[]): Promise<number>;

  /** Get available models */
  getModels(): string[];
}

/** Token counting estimation — providers override with exact counts */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/** Build a system + user message pair */
export function buildMessages(systemPrompt: string, userMessage: string): LLMMessage[] {
  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userMessage },
  ];
}

/** Truncate messages to fit within token limit */
export function truncateMessages(
  messages: LLMMessage[],
  maxTokens: number,
  countFn: (text: string) => number = estimateTokens
): LLMMessage[] {
  let totalTokens = 0;
  const result: LLMMessage[] = [];

  // Keep system messages first
  for (const msg of messages) {
    if (msg.role === 'system') {
      totalTokens += countFn(msg.content);
      result.push(msg);
    }
  }

  // Then add messages from the end until we hit the limit
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i]!;
    if (msg.role === 'system') continue;
    const tokens = countFn(msg.content);
    if (totalTokens + tokens > maxTokens) break;
    totalTokens += tokens;
    result.splice(result.findIndex(m => m.role !== 'system'), 0, msg);
  }

  return result;
}
