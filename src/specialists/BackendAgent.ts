/**
 * BackendAgent — API design, database, auth, server logic specialist.
 * Generates production-grade backend code.
 */

import { BaseAgent, type AgentResult } from '../agents/BaseAgent.js';
import type { LLMRouter } from '../llm/LLMRouter.js';
import type { ToolRegistry } from '../tools/ToolRegistry.js';
import type { Blackboard } from '../agents/Blackboard.js';
import { buildMessages } from '../llm/LLMProvider.js';

const BACKEND_SYSTEM_PROMPT = `You are a senior backend engineer specializing in production-grade server development.

Your expertise includes:
- REST API and GraphQL design following OpenAPI standards
- Database schema design (SQL and NoSQL) with proper indexing and migrations
- Authentication and authorization (JWT, OAuth2, RBAC)
- Server frameworks (Express, Fastify, NestJS, Hono)
- Caching strategies (Redis, memoization)
- Error handling with Result types, never throwing silently
- Testing (unit, integration, e2e)
- Security best practices (input validation, rate limiting, CORS)
- Performance optimization and observability

When generating code:
1. Use TypeScript strict mode with zero 'any'
2. Every function has explicit return types
3. Error handling uses Result<T, E> pattern
4. All inputs are validated with Zod
5. Every endpoint has proper error responses
6. Database queries use parameterized statements
7. Include JSDoc comments for public APIs

Output complete, runnable code. No placeholders, no TODOs, no stubs.`;

export interface BackendTask {
  type: 'api' | 'database' | 'auth' | 'middleware' | 'migration' | 'full_backend';
  description: string;
  framework?: string;
  database?: string;
  requirements?: string[];
}

export class BackendAgent extends BaseAgent {
  private llmRouter: LLMRouter;
  private toolRegistry: ToolRegistry;

  constructor(llmRouter: LLMRouter, toolRegistry: ToolRegistry, blackboard: Blackboard, eventBus: any) {
    super({
      name: 'BackendAgent',
      type: 'specialist',
      capabilities: ['backend', 'api', 'database', 'auth', 'server', 'typescript', 'nodejs'],
      priority: 80,
      maxConcurrent: 3,
    });
    this.llmRouter = llmRouter;
    this.toolRegistry = toolRegistry;
  }

  protected async run(task: unknown): Promise<AgentResult> {
    const backendTask = task as BackendTask;
    const userMessage = this.formatTask(backendTask);

    const messages = buildMessages(BACKEND_SYSTEM_PROMPT, userMessage);

    try {
      const response = await this.llmRouter.complete({
        messages,
        temperature: 0.3,
        maxTokens: 8192,
      });

      return {
        success: true,
        data: response.content,
        artifacts: {
          code: response.content,
          model: response.model,
          provider: response.provider,
          tokens: response.usage.totalTokens,
        },
        confidence: 0.9,
        nextActions: ['review_code', 'write_tests', 'setup_database'],
      };
    } catch (error) {
      return {
        success: false,
        data: null,
        artifacts: {},
        confidence: 0,
        nextActions: ['retry_with_different_model'],
      };
    }
  }

  private formatTask(task: BackendTask): string {
    const parts = [`Task type: ${task.type}`, `Description: ${task.description}`];
    if (task.framework) parts.push(`Framework: ${task.framework}`);
    if (task.database) parts.push(`Database: ${task.database}`);
    if (task.requirements) parts.push(`Requirements:\n${task.requirements.map(r => `- ${r}`).join('\n')}`);
    parts.push('\nGenerate complete, production-ready code. No placeholders.');
    return parts.join('\n\n');
  }
}
