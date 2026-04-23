/**
 * LLM module — Public API
 */

export type {
  LLMProvider,
  LLMRequest,
  LLMResponse,
  LLMStreamChunk,
  LLMMessage,
  LLMToolCall,
  LLMToolDefinition,
} from './LLMProvider.js';

export {
  estimateTokens,
  buildMessages,
  truncateMessages,
} from './LLMProvider.js';

export { ClaudeAdapter } from './ClaudeAdapter.js';
export type { ClaudeConfig } from './ClaudeAdapter.js';

export { OpenAIAdapter } from './OpenAIAdapter.js';
export type { OpenAIConfig } from './OpenAIAdapter.js';

export { GeminiAdapter } from './GeminiAdapter.js';
export type { GeminiConfig } from './GeminiAdapter.js';

export { OllamaAdapter } from './OllamaAdapter.js';
export type { OllamaConfig } from './OllamaAdapter.js';

export { LLMRouter } from './LLMRouter.js';
export type { RouterConfig, ProviderHealth } from './LLMRouter.js';
