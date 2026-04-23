/**
 * SwarmCoordinator — Coordinates multiple agents, handles conflicts, merges results.
 * The brain of the swarm.
 */

import { EventBus } from '../core/EventBus.js';
import { AgentRegistry } from '../core/AgentRegistry.js';
import { TaskQueue, type Task } from '../core/TaskQueue.js';
import { Ok, Err, type Result } from '../core/Result.js';
import { getLogger } from '../core/Logger.js';
import type { BaseAgent, AgentResult } from './BaseAgent.js';

export interface CoordinationStrategy {
  name: string;
  selectAgents(task: Task, registry: AgentRegistry): string[];
  mergeResults(results: Map<string, AgentResult>): AgentResult;
  resolveConflicts(conflicts: Conflict[]): ConflictResolution;
}

export interface Conflict {
  id: string;
  type: 'result_mismatch' | 'resource_contention' | 'priority_inversion' | 'deadlock';
  agents: string[];
  taskId: string;
  details: Record<string, unknown>;
}

export interface ConflictResolution {
  strategy: 'vote' | 'evidence_ranking' | 'priority' | 'retry' | 'escalate';
  winner?: string;
  mergedResult?: AgentResult;
  action: 'proceed' | 'retry' | 'abort' | 'delegate';
}

export interface SwarmExecutionPlan {
  taskId: string;
  phases: ExecutionPhase[];
  estimatedDuration: number;
  requiredAgents: string[];
  fallbackPlan?: SwarmExecutionPlan;
}

export interface ExecutionPhase {
  name: string;
  agents: string[];
  parallel: boolean;
  dependencies: string[];
  timeout: number;
}

export class SwarmCoordinator {
  private eventBus: EventBus;
  private registry: AgentRegistry;
  private taskQueue: TaskQueue;
  private strategy: CoordinationStrategy;
  private activeExecutions = new Map<string, SwarmExecutionPlan>();
  private logger = getLogger('SwarmCoordinator');

  constructor(
    eventBus: EventBus,
    registry: AgentRegistry,
    taskQueue: TaskQueue,
    strategy?: CoordinationStrategy
  ) {
    this.eventBus = eventBus;
    this.registry = registry;
    this.taskQueue = taskQueue;
    this.strategy = strategy ?? new DefaultCoordinationStrategy();

    // Listen for coordination events
    this.eventBus.on('coordinator:delegate', (envelope) => {
      const { taskId, capabilities } = envelope.payload as { taskId: string; capabilities: string[] };
      this.delegateTask(taskId, capabilities);
    });
  }

  /** Create an execution plan for a complex task */
  planExecution(task: Task): Result<SwarmExecutionPlan, Error> {
    const requiredCapabilities = task.requiredCapabilities;
    const availableAgents = this.registry.findByCapabilities(requiredCapabilities);

    if (availableAgents.length === 0) {
      return Err(new Error(`No agents available for capabilities: ${requiredCapabilities.join(', ')}`));
    }

    // Decompose task into phases
    const phases: ExecutionPhase[] = [];
    const primaryAgent = availableAgents[0]!;

    phases.push({
      name: 'analysis',
      agents: [primaryAgent.id],
      parallel: false,
      dependencies: [],
      timeout: 60000,
    });

    // If multiple agents are needed, add parallel execution phase
    if (availableAgents.length > 1) {
      phases.push({
        name: 'execution',
        agents: availableAgents.slice(0, 3).map(a => a.id),
        parallel: true,
        dependencies: ['analysis'],
        timeout: 120000,
      });
    }

    phases.push({
      name: 'synthesis',
      agents: [primaryAgent.id],
      parallel: false,
      dependencies: availableAgents.length > 1 ? ['execution'] : ['analysis'],
      timeout: 60000,
    });

    const plan: SwarmExecutionPlan = {
      taskId: task.id,
      phases,
      estimatedDuration: phases.reduce((sum, p) => sum + p.timeout, 0),
      requiredAgents: [...new Set(phases.flatMap(p => p.agents))],
    };

    this.activeExecutions.set(task.id, plan);
    this.eventBus.emit('coordinator:planned', { taskId: task.id, phases: phases.length }, 'SwarmCoordinator');

    return Ok(plan);
  }

  /** Delegate a task to the best available agent */
  delegateTask(taskId: string, capabilities: string[]): Result<string, Error> {
    const bestAgent = this.registry.findBest(capabilities);
    if (!bestAgent) {
      return Err(new Error(`No agent found for capabilities: ${capabilities.join(', ')}`));
    }

    const assignResult = this.taskQueue.assign(taskId, bestAgent.id);
    if (!assignResult.ok) return assignResult as Result<string, Error>;

    this.eventBus.emit('coordinator:delegated', {
      taskId,
      agentId: bestAgent.id,
      agentName: bestAgent.name,
    }, 'SwarmCoordinator');

    return Ok(bestAgent.id);
  }

  /** Merge results from multiple agents */
  mergeResults(results: Map<string, AgentResult>): AgentResult {
    return this.strategy.mergeResults(results);
  }

  /** Resolve conflicts between agents */
  resolveConflicts(conflicts: Conflict[]): ConflictResolution {
    if (conflicts.length === 0) {
      return { strategy: 'vote', action: 'proceed' };
    }
    return this.strategy.resolveConflicts(conflicts);
  }

  /** Get active execution plans */
  getActivePlans(): SwarmExecutionPlan[] {
    return [...this.activeExecutions.values()];
  }

  /** Cancel an execution plan */
  cancelPlan(taskId: string): Result<void, Error> {
    const plan = this.activeExecutions.get(taskId);
    if (!plan) return Err(new Error(`No plan found for task ${taskId}`));

    for (const phase of plan.phases) {
      for (const agentId of phase.agents) {
        this.taskQueue.cancel(`${taskId}:${phase.name}:${agentId}`);
      }
    }

    this.activeExecutions.delete(taskId);
    return Ok(undefined);
  }
}

/** Default coordination strategy — priority-based with evidence ranking */
export class DefaultCoordinationStrategy implements CoordinationStrategy {
  name = 'default';

  selectAgents(task: Task, registry: AgentRegistry): string[] {
    const agents = registry.findByCapabilities(task.requiredCapabilities);
    return agents.slice(0, 3).map(a => a.id);
  }

  mergeResults(results: Map<string, AgentResult>): AgentResult {
    if (results.size === 0) {
      return { success: false, data: null, artifacts: {}, confidence: 0 };
    }
    if (results.size === 1) {
      return [...results.values()][0]!;
    }

    // Find the result with highest confidence
    let best: AgentResult | null = null;
    let bestConfidence = -1;

    for (const result of results.values()) {
      if (result.confidence > bestConfidence) {
        bestConfidence = result.confidence;
        best = result;
      }
    }

    // Merge artifacts from all results
    const mergedArtifacts: Record<string, unknown> = {};
    for (const result of results.values()) {
      Object.assign(mergedArtifacts, result.artifacts);
    }

    return {
      success: results.values().next().value!.success,
      data: best?.data ?? results.values().next().value!.data,
      artifacts: mergedArtifacts,
      confidence: bestConfidence,
      nextActions: [...new Set([...results.values()].flatMap(r => r.nextActions ?? []))],
    };
  }

  resolveConflicts(conflicts: Conflict[]): ConflictResolution {
    // Simple priority-based resolution
    const conflict = conflicts[0];
    if (!conflict) {
      return { strategy: 'vote', action: 'proceed' };
    }

    if (conflict.type === 'result_mismatch') {
      return {
        strategy: 'evidence_ranking',
        action: 'proceed',
        winner: conflict.agents[0],
      };
    }

    if (conflict.type === 'resource_contention') {
      return {
        strategy: 'priority',
        action: 'proceed',
        winner: conflict.agents[0],
      };
    }

    if (conflict.type === 'deadlock') {
      return {
        strategy: 'retry',
        action: 'retry',
      };
    }

    return {
      strategy: 'escalate',
      action: 'delegate',
    };
  }
}
