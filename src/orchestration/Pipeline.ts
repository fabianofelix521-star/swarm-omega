/**
 * Pipeline — Sequential agent execution pipeline.
 * Tasks flow through agents in order, each transforming the output.
 */

import { EventBus } from '../core/EventBus.js';
import { Ok, Err, type Result } from '../core/Result.js';
import { getLogger } from '../core/Logger.js';
import type { BaseAgent, AgentResult } from '../agents/BaseAgent.js';

export interface PipelineStage {
  agent: BaseAgent;
  name: string;
  timeout: number;
  retryOnFailure: boolean;
  maxRetries: number;
}

export interface PipelineResult {
  success: boolean;
  stages: StageResult[];
  finalOutput: unknown;
  totalDuration: number;
}

export interface StageResult {
  stageName: string;
  agentName: string;
  success: boolean;
  output: unknown;
  duration: number;
  retries: number;
  error?: string;
}

export class Pipeline {
  private stages: PipelineStage[] = [];
  private eventBus: EventBus;
  private logger = getLogger('Pipeline');

  constructor(eventBus: EventBus) {
    this.eventBus = eventBus;
  }

  /** Add a stage to the pipeline */
  addStage(agent: BaseAgent, options?: Partial<Omit<PipelineStage, 'agent'>>): Pipeline {
    this.stages.push({
      agent,
      name: options?.name ?? agent.name,
      timeout: options?.timeout ?? 60000,
      retryOnFailure: options?.retryOnFailure ?? true,
      maxRetries: options?.maxRetries ?? 2,
    });
    return this;
  }

  /** Execute the pipeline sequentially */
  async execute(input: unknown): Promise<Result<PipelineResult, Error>> {
    const startTime = Date.now();
    const results: StageResult[] = [];
    let currentInput = input;

    this.eventBus.emit('pipeline:started', {
      stages: this.stages.map(s => s.name),
    }, 'Pipeline');

    for (const stage of this.stages) {
      const stageStart = Date.now();
      let stageResult: StageResult;
      let retries = 0;

      // Execute with retry logic
      while (true) {
        try {
          const result = await this.executeStage(stage, currentInput);
          stageResult = {
            stageName: stage.name,
            agentName: stage.agent.name,
            success: result.success,
            output: result.data,
            duration: Date.now() - stageStart,
            retries,
          };

          if (result.success) {
            currentInput = result.data;
            break;
          }

          if (!stage.retryOnFailure || retries >= stage.maxRetries) {
            stageResult.error = JSON.stringify(result.data);
            break;
          }

          retries++;
          this.logger.warn(`Retrying stage ${stage.name} (attempt ${retries})`);
        } catch (error) {
          stageResult = {
            stageName: stage.name,
            agentName: stage.agent.name,
            success: false,
            output: null,
            duration: Date.now() - stageStart,
            retries,
            error: error instanceof Error ? error.message : String(error),
          };

          if (!stage.retryOnFailure || retries >= stage.maxRetries) break;
          retries++;
        }
      }

      results.push(stageResult);

      this.eventBus.emit('pipeline:stage:completed', {
        stage: stage.name,
        success: stageResult.success,
        duration: stageResult.duration,
      }, 'Pipeline');

      // Stop pipeline on failure unless configured to continue
      if (!stageResult.success) {
        this.eventBus.emit('pipeline:failed', {
          failedStage: stage.name,
          error: stageResult.error,
        }, 'Pipeline');

        return Ok({
          success: false,
          stages: results,
          finalOutput: null,
          totalDuration: Date.now() - startTime,
        });
      }
    }

    this.eventBus.emit('pipeline:completed', {
      stages: results.length,
      totalDuration: Date.now() - startTime,
    }, 'Pipeline');

    return Ok({
      success: true,
      stages: results,
      finalOutput: currentInput,
      totalDuration: Date.now() - startTime,
    });
  }

  /** Execute a single stage */
  private async executeStage(stage: PipelineStage, input: unknown): Promise<AgentResult> {
    return new Promise<AgentResult>((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        reject(new Error(`Stage ${stage.name} timed out after ${stage.timeout}ms`));
      }, stage.timeout);

      stage.agent.execute(input, {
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

  /** Get pipeline stages */
  getStages(): string[] {
    return this.stages.map(s => s.name);
  }

  /** Clear all stages */
  clear(): void {
    this.stages = [];
  }
}
