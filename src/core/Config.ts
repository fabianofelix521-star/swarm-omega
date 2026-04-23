/**
 * Config — Zod-validated configuration system.
 * Single source of truth for all runtime settings.
 */

import { z } from 'zod';

export const LLMProviderSchema = z.enum(['claude', 'openai', 'gemini', 'ollama', 'custom']);
export type LLMProvider = z.infer<typeof LLMProviderSchema>;

export const LLMConfigSchema = z.object({
  provider: LLMProviderSchema,
  model: z.string().min(1),
  apiKey: z.string().optional(),
  baseUrl: z.string().url().optional(),
  maxTokens: z.number().int().positive().default(4096),
  temperature: z.number().min(0).max(2).default(0.7),
  topP: z.number().min(0).max(1).default(1),
  timeout: z.number().int().positive().default(60000),
  retries: z.number().int().min(0).max(5).default(3),
});
export type LLMConfig = z.infer<typeof LLMConfigSchema>;

export const AgentConfigSchema = z.object({
  maxConcurrent: z.number().int().positive().default(10),
  taskTimeout: z.number().int().positive().default(300000),
  retryAttempts: z.number().int().min(0).max(10).default(3),
  heartbeatInterval: z.number().int().positive().default(30000),
});
export type AgentConfig = z.infer<typeof AgentConfigSchema>;

export const MemoryConfigSchema = z.object({
  dbPath: z.string().default('./swarm-omega.db'),
  embeddingModel: z.string().default('text-embedding-3-small'),
  maxContextTokens: z.number().int().positive().default(128000),
  hotMemoryLimit: z.number().int().positive().default(50),
  warmMemoryLimit: z.number().int().positive().default(200),
});
export type MemoryConfig = z.infer<typeof MemoryConfigSchema>;

export const ServerConfigSchema = z.object({
  port: z.number().int().min(1).max(65535).default(3456),
  host: z.string().default('0.0.0.0'),
  cors: z.boolean().default(true),
});
export type ServerConfig = z.infer<typeof ServerConfigSchema>;

export const SwarmConfigSchema = z.object({
  name: z.string().min(1).default('swarm-omega'),
  version: z.string().default('1.0.0'),
  logLevel: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
  llm: LLMConfigSchema.default({
    provider: 'openai',
    model: 'gpt-4o',
    maxTokens: 4096,
    temperature: 0.7,
    topP: 1,
    timeout: 60000,
    retries: 3,
  }),
  agents: AgentConfigSchema.default({}),
  memory: MemoryConfigSchema.default({}),
  server: ServerConfigSchema.default({}),
  llmProviders: z.record(LLMConfigSchema).default({}),
});
export type SwarmConfig = z.infer<typeof SwarmConfigSchema>;

/** Load and validate config from environment + overrides */
export function loadConfig(overrides?: Partial<SwarmConfig>): Result<SwarmConfig, Error> {
  // Inline Result to avoid circular import
  try {
    const envDefaults: Partial<SwarmConfig> = {
      llm: {
        provider: (process.env.LLM_PROVIDER as LLMProvider) || 'openai',
        model: process.env.LLM_MODEL || 'gpt-4o',
        apiKey: process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY,
        baseUrl: process.env.OLLAMA_BASE_URL,
        maxTokens: parseInt(process.env.LLM_MAX_TOKENS || '4096', 10),
        temperature: parseFloat(process.env.LLM_TEMPERATURE || '0.7'),
        topP: parseFloat(process.env.LLM_TOP_P || '1'),
        timeout: parseInt(process.env.LLM_TIMEOUT || '60000', 10),
        retries: parseInt(process.env.LLM_RETRIES || '3', 10),
      },
      memory: {
        dbPath: process.env.DB_PATH || './swarm-omega.db',
        embeddingModel: process.env.EMBEDDING_MODEL || 'text-embedding-3-small',
        maxContextTokens: parseInt(process.env.MAX_CONTEXT_TOKENS || '128000', 10),
        hotMemoryLimit: parseInt(process.env.HOT_MEMORY_LIMIT || '50', 10),
        warmMemoryLimit: parseInt(process.env.WARM_MEMORY_LIMIT || '200', 10),
      },
      server: {
        port: parseInt(process.env.PORT || '3456', 10),
        host: process.env.HOST || '0.0.0.0',
        cors: process.env.CORS !== 'false',
      },
    };

    const merged = deepMerge(envDefaults, overrides ?? {});
    const parsed = SwarmConfigSchema.safeParse(merged);

    if (!parsed.success) {
      const errors = parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ');
      return { ok: false, error: new Error(`Config validation failed: ${errors}`) };
    }

    return { ok: true, value: parsed.data };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error : new Error(String(error)) };
  }
}

function deepMerge<T extends Record<string, unknown>>(target: T, source: Record<string, unknown>): T {
  const result = { ...target } as Record<string, unknown>;
  for (const key of Object.keys(source)) {
    if (
      typeof source[key] === 'object' &&
      source[key] !== null &&
      !Array.isArray(source[key]) &&
      typeof result[key] === 'object' &&
      result[key] !== null
    ) {
      result[key] = deepMerge(
        result[key] as Record<string, unknown>,
        source[key] as Record<string, unknown>
      );
    } else if (source[key] !== undefined) {
      result[key] = source[key];
    }
  }
  return result as T;
}

// Re-export Result type locally to avoid circular dependency
interface Result<T, E = Error> {
  ok: boolean;
  value?: T;
  error?: E;
}
