/**
 * ToolRegistry — Dynamic tool registration and execution.
 * Agents discover and use tools through this registry.
 */

import { nanoid } from 'nanoid';
import { Ok, Err, type Result } from '../core/Result.js';
import { getLogger } from '../core/Logger.js';

export interface ToolDefinition {
  name: string;
  description: string;
  category: string;
  parameters: ToolParameter[];
  returns: { type: string; description: string };
}

export interface ToolParameter {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'object' | 'array';
  description: string;
  required: boolean;
  default?: unknown;
}

export interface ToolExecution {
  id: string;
  toolName: string;
  agentId: string;
  parameters: Record<string, unknown>;
  result: unknown;
  success: boolean;
  error?: string;
  duration: number;
  timestamp: number;
}

export type ToolHandler = (params: Record<string, unknown>) => Promise<unknown>;

export class ToolRegistry {
  private tools = new Map<string, { definition: ToolDefinition; handler: ToolHandler }>();
  private executions: ToolExecution[] = [];
  private logger = getLogger('ToolRegistry');

  /** Register a tool */
  register(definition: ToolDefinition, handler: ToolHandler): Result<void, Error> {
    if (this.tools.has(definition.name)) {
      return Err(new Error(`Tool ${definition.name} already registered`));
    }
    this.tools.set(definition.name, { definition, handler });
    this.logger.info(`Tool registered: ${definition.name} (${definition.category})`);
    return Ok(undefined);
  }

  /** Unregister a tool */
  unregister(toolName: string): Result<void, Error> {
    if (!this.tools.has(toolName)) {
      return Err(new Error(`Tool ${toolName} not found`));
    }
    this.tools.delete(toolName);
    return Ok(undefined);
  }

  /** Execute a tool */
  async execute(
    toolName: string,
    parameters: Record<string, unknown>,
    agentId: string
  ): Promise<Result<unknown, Error>> {
    const tool = this.tools.get(toolName);
    if (!tool) {
      return Err(new Error(`Tool ${toolName} not found`));
    }

    // Validate required parameters
    for (const param of tool.definition.parameters) {
      if (param.required && parameters[param.name] === undefined) {
        return Err(new Error(`Missing required parameter: ${param.name}`));
      }
    }

    const startTime = Date.now();
    try {
      const result = await tool.handler(parameters);
      const execution: ToolExecution = {
        id: nanoid(),
        toolName,
        agentId,
        parameters,
        result,
        success: true,
        duration: Date.now() - startTime,
        timestamp: Date.now(),
      };
      this.executions.push(execution);
      return Ok(result);
    } catch (error) {
      const execution: ToolExecution = {
        id: nanoid(),
        toolName,
        agentId,
        parameters,
        result: null,
        success: false,
        error: error instanceof Error ? error.message : String(error),
        duration: Date.now() - startTime,
        timestamp: Date.now(),
      };
      this.executions.push(execution);
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /** Get tool definition */
  getDefinition(toolName: string): ToolDefinition | undefined {
    return this.tools.get(toolName)?.definition;
  }

  /** List all tools */
  list(): ToolDefinition[] {
    return [...this.tools.values()].map(t => t.definition);
  }

  /** List tools by category */
  listByCategory(category: string): ToolDefinition[] {
    return [...this.tools.values()]
      .filter(t => t.definition.category === category)
      .map(t => t.definition);
  }

  /** Get execution history */
  getHistory(limit = 100): ToolExecution[] {
    return this.executions.slice(-limit);
  }

  /** Get execution stats */
  getStats(): { totalExecutions: number; successRate: number; avgDuration: number; byTool: Record<string, number> } {
    const total = this.executions.length;
    const successful = this.executions.filter(e => e.success).length;
    const avgDuration = total > 0 ? this.executions.reduce((sum, e) => sum + e.duration, 0) / total : 0;
    const byTool: Record<string, number> = {};
    for (const e of this.executions) {
      byTool[e.toolName] = (byTool[e.toolName] ?? 0) + 1;
    }
    return { totalExecutions: total, successRate: total > 0 ? successful / total : 0, avgDuration, byTool };
  }

  /** Convert all tools to LLM tool definitions */
  toLLMTools(): { type: 'function'; function: { name: string; description: string; parameters: Record<string, unknown> } }[] {
    return [...this.tools.values()].map(t => ({
      type: 'function' as const,
      function: {
        name: t.definition.name,
        description: t.definition.description,
        parameters: {
          type: 'object',
          properties: Object.fromEntries(
            t.definition.parameters.map(p => [
              p.name,
              { type: p.type, description: p.description, ...(p.default !== undefined && { default: p.default }) },
            ])
          ),
          required: t.definition.parameters.filter(p => p.required).map(p => p.name),
        },
      },
    }));
  }
}
