/**
 * ParallelSwarm — Execute multiple agents in parallel and merge results.
 * For tasks that benefit from diverse perspectives.
 */

import { EventBus } from '../core/EventBus.js';
import { Ok, Err, type Result } from '../core/Result.js';
import { getLogger } from '../core/Logger.js';
import type { BaseAgent, AgentResult } from '../agents/BaseAgent.js';

export interface SwarmOptions {
  maxConcurrent: number;
  timeout: number;
  mergeStrategy: 'best_confidence' | 'vote' | 'consensus' | 'all';
  failFast: boolean;
}

export interface SwarmResult {
  success: boolean;
  agentResults: Map<string, AgentResult>;
  mergedResult: AgentResult | null;
  duration: number;
  errors: string[];
}

const DEFAULT_OPTIONS: SwarmOptions = {
  maxConcurrent: 5,
  timeout: 120000,
  mergeStrategy: 'best_confidence',
  failFast: false,
};

export class ParallelSwarm {
  private eventBus: EventBus;
  private options: SwarmOptions;
  private logger = getLogger('ParallelSwarm');

  constructor(eventBus: EventBus, options?: Partial<SwarmOptions>) {
    this.eventBus = eventBus;
    this.options = { ...DEFAULT_OPTIONS, ...options };
  }

  /** Execute multiple agents in parallel */
  async execute(agents: BaseAgent[], input: unknown): Promise<Result<SwarmResult, Error>> {
    const startTime = Date.now();
    const results = new Map<string, AgentResult>();
    const errors: string[] = [];

    this.eventBus.emit('swarm:started', {
      agentCount: agents.length,
      strategy: this.options.mergeStrategy,
    }, 'ParallelSwarm');

    // Execute agents in batches
    const batches = this.createBatches(agents, this.options.maxConcurrent);

    for (const batch of batches) {
      const batchPromises = batch.map(async (agent) => {
        try {
          const result = await this.executeAgentWithTimeout(agent, input);
          results.set(agent.id, result);
          this.eventBus.emit('swarm:agent:completed', {
            agentId: agent.id,
            agentName: agent.name,
            success: result.success,
          }, 'ParallelSwarm');
          return result;
        } catch (error) {
          const errorMsg = error instanceof Error ? error.message : String(error);
          errors.push(`${agent.name}: ${errorMsg}`);
          this.eventBus.emit('swarm:agent:failed', {
            agentId: agent.id,
            agentName: agent.name,
            error: errorMsg,
          }, 'ParallelSwarm');

          if (this.options.failFast) {
            throw error;
          }

          // Record failure
          const failResult: AgentResult = {
            success: false,
            data: null,
            artifacts: {},
            confidence: 0,
          };
          results.set(agent.id, failResult);
          return failResult;
        }
      });

      await Promise.all(batchPromises);
    }

    // Merge results
    const mergedResult = this.mergeResults(results);

    const swarmResult: SwarmResult = {
      success: [...results.values()].some(r => r.success),
      agentResults: results,
      mergedResult,
      duration: Date.now() - startTime,
      errors,
    };

    this.eventBus.emit('swarm:completed', {
      success: swarmResult.success,
      duration: swarmResult.duration,
      agentCount: results.size,
    }, 'ParallelSwarm');

    return Ok(swarmResult);
  }

  /** Execute a single agent with timeout */
  private async executeAgentWithTimeout(agent: BaseAgent, input: unknown): Promise<AgentResult> {
    return new Promise<AgentResult>((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        reject(new Error(`Agent ${agent.name} timed out after ${this.options.timeout}ms`));
      }, this.options.timeout);

      agent.execute(input, {
        resolve: (result: unknown) => {
          clearTimeout(timeoutId);
          resolve(result as AgentResult);
        },
        reject: (error: Error) => {
          clearTimeout(timeoutId);
          reject(error);
        },
      });
    });
  }

  /** Merge results based on strategy */
  private mergeResults(results: Map<string, AgentResult>): AgentResult | null {
    if (results.size === 0) return null;

    const successfulResults = [...results.values()].filter(r => r.success);
    if (successfulResults.length === 0) {
      // Return the first result even if failed
      return results.values().next().value ?? null;
    }

    switch (this.options.mergeStrategy) {
      case 'best_confidence': {
        // Return the result with highest confidence
        return successfulResults.reduce((best, current) =>
          current.confidence > best.confidence ? current : best
        );
      }

      case 'vote': {
        // Majority vote on success/failure
        const successCount = successfulResults.length;
        const totalCount = results.size;
        return {
          success: successCount > totalCount / 2,
          data: successfulResults[0]?.data,
          artifacts: successfulResults.reduce((acc, r) => ({ ...acc, ...r.artifacts }), {} as Record<string, unknown>),
          confidence: successCount / totalCount,
          nextActions: [...new Set(successfulResults.flatMap(r => r.nextActions ?? []))],
        };
      }

      case 'consensus': {
        // All agents must agree
        if (successfulResults.length === results.size) {
          return {
            success: true,
            data: successfulResults[0]?.data,
            artifacts: successfulResults.reduce((acc, r) => ({ ...acc, ...r.artifacts }), {} as Record<string, unknown>),
            confidence: Math.min(...successfulResults.map(r => r.confidence)),
            nextActions: [...new Set(successfulResults.flatMap(r => r.nextActions ?? []))],
          };
        }
        return {
          success: false,
          data: 'Consensus not reached',
          artifacts: {},
          confidence: 0,
        };
      }

      case 'all': {
        // Return all results as an array
        return {
          success: successfulResults.length > 0,
          data: successfulResults.map(r => r.data),
          artifacts: successfulResults.reduce((acc, r) => ({ ...acc, ...r.artifacts }), {} as Record<string, unknown>),
          confidence: successfulResults.reduce((sum, r) => sum + r.confidence, 0) / successfulResults.length,
          nextActions: [...new Set(successfulResults.flatMap(r => r.nextActions ?? []))],
        };
      }
    }
  }

  /** Create batches for parallel execution */
  private createBatches<T>(items: T[], batchSize: number): T[][] {
    const batches: T[][] = [];
    for (let i = 0; i < items.length; i += batchSize) {
      batches.push(items.slice(i, i + batchSize));
    }
    return batches;
  }
}
