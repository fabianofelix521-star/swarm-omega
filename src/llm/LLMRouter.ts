/**
 * LLMRouter — Routes requests to the best available LLM.
 * Considers task type, cost, latency, and availability.
 */

import type { LLMProvider, LLMRequest, LLMResponse, LLMStreamChunk } from './LLMProvider.js';
import { Ok, Err, type Result } from '../core/Result.js';
import { getLogger } from '../core/Logger.js';

export interface RouterConfig {
  defaultProvider: string;
  fallbackChain: string[];
  costOptimization: boolean;
  latencyOptimization: boolean;
  taskModelMapping: Record<string, string>;
}

export interface ProviderHealth {
  name: string;
  available: boolean;
  avgLatencyMs: number;
  successRate: number;
  totalRequests: number;
  lastError?: string;
  lastCheck: number;
}

const DEFAULT_ROUTER_CONFIG: RouterConfig = {
  defaultProvider: 'openai',
  fallbackChain: ['openai', 'claude', 'gemini', 'ollama'],
  costOptimization: true,
  latencyOptimization: false,
  taskModelMapping: {
    'code_generation': 'claude',
    'code_review': 'openai',
    'creative_writing': 'claude',
    'analysis': 'openai',
    'summarization': 'gemini',
    'translation': 'gemini',
    'chat': 'openai',
    'reasoning': 'claude',
    'local': 'ollama',
  },
};

export class LLMRouter implements LLMProvider {
  readonly name = 'LLMRouter';
  readonly provider = 'router';

  private providers = new Map<string, LLMProvider>();
  private health = new Map<string, ProviderHealth>();
  private config: RouterConfig;
  private logger = getLogger('LLMRouter');

  constructor(config?: Partial<RouterConfig>) {
    this.config = { ...DEFAULT_ROUTER_CONFIG, ...config };
  }

  /** Register a provider */
  registerProvider(provider: LLMProvider): Result<void, Error> {
    this.providers.set(provider.provider, provider);
    this.health.set(provider.provider, {
      name: provider.name,
      available: false,
      avgLatencyMs: 0,
      successRate: 1,
      totalRequests: 0,
      lastCheck: 0,
    });
    this.logger.info(`Registered LLM provider: ${provider.name} (${provider.provider})`);
    return Ok(undefined);
  }

  /** Unregister a provider */
  unregisterProvider(providerName: string): Result<void, Error> {
    if (!this.providers.has(providerName)) {
      return Err(new Error(`Provider ${providerName} not found`));
    }
    this.providers.delete(providerName);
    this.health.delete(providerName);
    return Ok(undefined);
  }

  /** Check all providers availability */
  async checkAvailability(): Promise<void> {
    for (const [name, provider] of this.providers) {
      try {
        const available = await provider.isAvailable();
        const health = this.health.get(name)!;
        health.available = available;
        health.lastCheck = Date.now();
      } catch {
        const health = this.health.get(name)!;
        health.available = false;
        health.lastCheck = Date.now();
      }
    }
  }

  /** Route a request to the best provider */
  async complete(request: LLMRequest): Promise<LLMResponse> {
    const provider = this.selectProvider(request);
    if (!provider) {
      throw new Error('No LLM provider available');
    }

    const startTime = Date.now();
    try {
      const response = await provider.complete(request);
      this.recordSuccess(provider.provider, Date.now() - startTime);
      return { ...response, provider: provider.provider };
    } catch (error) {
      this.recordFailure(provider.provider, error instanceof Error ? error.message : String(error));
      // Try fallback
      return this.fallbackComplete(request, provider.provider);
    }
  }

  async *stream(request: LLMRequest): AsyncIterable<LLMStreamChunk> {
    const provider = this.selectProvider(request);
    if (!provider) {
      throw new Error('No LLM provider available');
    }

    try {
      yield* provider.stream(request);
    } catch (error) {
      this.logger.error(`Stream failed for ${provider.provider}: ${String(error)}`);
      // Fallback to non-streaming
      const fallback = this.getFallbackProvider(provider.provider);
      if (fallback) {
        const response = await fallback.complete(request);
        yield {
          id: response.id,
          content: response.content,
          done: true,
          usage: response.usage,
        };
      }
    }
  }

  async countTokens(messages: import('./LLMProvider.js').LLMMessage[]): Promise<number> {
    const provider = this.selectProvider({ messages: messages as import('./LLMProvider.js').LLMMessage[] });
    return provider?.countTokens(messages as import('./LLMProvider.js').LLMMessage[]) ?? messages.reduce((sum, m) => sum + estimateTokens(m.content), 0);
  }

  getModels(): string[] {
    return [...this.providers.values()].flatMap(p => p.getModels());
  }

  async isAvailable(): Promise<boolean> {
    await this.checkAvailability();
    return [...this.health.values()].some(h => h.available);
  }

  /** Get provider health status */
  getHealthStatus(): Map<string, ProviderHealth> {
    return new Map(this.health);
  }

  /** Select the best provider for a request */
  private selectProvider(request: LLMRequest): LLMProvider | null {
    // Check if a specific model is requested
    if (request.model) {
      for (const provider of this.providers.values()) {
        if (provider.getModels().includes(request.model)) {
          const health = this.health.get(provider.provider);
          if (health?.available !== false) return provider;
        }
      }
    }

    // Check task-based routing
    const taskType = (request as Record<string, unknown>).taskType as string | undefined;
    if (taskType && this.config.taskModelMapping[taskType]) {
      const preferredProvider = this.config.taskModelMapping[taskType];
      const provider = this.providers.get(preferredProvider);
      if (provider) {
        const health = this.health.get(preferredProvider);
        if (health?.available !== false) return provider;
      }
    }

    // Use default provider
    const defaultProvider = this.providers.get(this.config.defaultProvider);
    if (defaultProvider) {
      const health = this.health.get(this.config.defaultProvider);
      if (health?.available !== false) return defaultProvider;
    }

    // Fallback chain
    for (const name of this.config.fallbackChain) {
      const provider = this.providers.get(name);
      if (provider) {
        const health = this.health.get(name);
        if (health?.available !== false) return provider;
      }
    }

    // Return first available
    for (const [name, provider] of this.providers) {
      const health = this.health.get(name);
      if (health?.available !== false) return provider;
    }

    return null;
  }

  private getFallbackProvider(excludeProvider: string): LLMProvider | null {
    for (const name of this.config.fallbackChain) {
      if (name === excludeProvider) continue;
      const provider = this.providers.get(name);
      if (provider) {
        const health = this.health.get(name);
        if (health?.available !== false) return provider;
      }
    }
    return null;
  }

  private async fallbackComplete(request: LLMRequest, excludeProvider: string): Promise<LLMResponse> {
    const fallback = this.getFallbackProvider(excludeProvider);
    if (!fallback) throw new Error('All LLM providers failed');

    this.logger.info(`Falling back to ${fallback.provider}`);
    const response = await fallback.complete(request);
    return { ...response, provider: fallback.provider };
  }

  private recordSuccess(provider: string, latencyMs: number): void {
    const health = this.health.get(provider);
    if (!health) return;
    health.totalRequests++;
    health.avgLatencyMs = (health.avgLatencyMs * (health.totalRequests - 1) + latencyMs) / health.totalRequests;
    health.successRate = (health.successRate * (health.totalRequests - 1) + 1) / health.totalRequests;
  }

  private recordFailure(provider: string, error: string): void {
    const health = this.health.get(provider);
    if (!health) return;
    health.totalRequests++;
    health.successRate = (health.successRate * (health.totalRequests - 1)) / health.totalRequests;
    health.lastError = error;
  }
}

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}
