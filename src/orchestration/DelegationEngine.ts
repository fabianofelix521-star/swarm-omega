/**
 * DelegationEngine — Auto-delegates tasks to best-fit agent.
 * Analyzes task requirements and matches with agent capabilities.
 */

import { AgentRegistry } from '../core/AgentRegistry.js';
import { TaskQueue, type Task } from '../core/TaskQueue.js';
import { EventBus } from '../core/EventBus.js';
import { Ok, Err, type Result } from '../core/Result.js';
import { getLogger } from '../core/Logger.js';

export interface DelegationRule {
  taskType: string;
  requiredCapabilities: string[];
  preferredAgent?: string;
  priority: number;
}

export interface DelegationResult {
  taskId: string;
  agentId: string;
  agentName: string;
  confidence: number;
  reason: string;
}

export class DelegationEngine {
  private registry: AgentRegistry;
  private taskQueue: TaskQueue;
  private eventBus: EventBus;
  private rules: DelegationRule[] = [];
  private delegationHistory: DelegationResult[] = [];
  private logger = getLogger('DelegationEngine');

  constructor(registry: AgentRegistry, taskQueue: TaskQueue, eventBus: EventBus) {
    this.registry = registry;
    this.taskQueue = taskQueue;
    this.eventBus = eventBus;
  }

  /** Register a delegation rule */
  addRule(rule: DelegationRule): void {
    this.rules.push(rule);
    this.rules.sort((a, b) => b.priority - a.priority);
    this.logger.info(`Delegation rule added: ${rule.taskType} -> ${rule.preferredAgent ?? 'auto'}`);
  }

  /** Delegate a task to the best agent */
  delegate(task: Task): Result<DelegationResult, Error> {
    // Check for explicit rules first
    const matchingRule = this.rules.find(r => r.taskType === task.type);
    if (matchingRule?.preferredAgent) {
      const agent = this.registry.get(matchingRule.preferredAgent);
      if (agent) {
        const result: DelegationResult = {
          taskId: task.id,
          agentId: agent.id,
          agentName: agent.name,
          confidence: 1.0,
          reason: `Matched explicit rule for task type: ${task.type}`,
        };
        this.recordDelegation(result);
        this.taskQueue.assign(task.id, agent.id);
        return Ok(result);
      }
    }

    // Find best agent by capabilities
    const capabilities = matchingRule?.requiredCapabilities ?? task.requiredCapabilities;
    const bestAgent = this.registry.findBest(capabilities);

    if (!bestAgent) {
      const error = `No agent found for capabilities: ${capabilities.join(', ')}`;
      this.logger.error(error);
      return Err(new Error(error));
    }

    // Calculate confidence based on capability match
    const matchedCaps = capabilities.filter(c => bestAgent.capabilities.includes(c));
    const confidence = capabilities.length > 0 ? matchedCaps.length / capabilities.length : 0.5;

    const result: DelegationResult = {
      taskId: task.id,
      agentId: bestAgent.id,
      agentName: bestAgent.name,
      confidence,
      reason: `Matched ${matchedCaps.length}/${capabilities.length} capabilities`,
    };

    this.recordDelegation(result);
    this.taskQueue.assign(task.id, bestAgent.id);
    this.eventBus.emit('delegation:assigned', result, 'DelegationEngine');

    return Ok(result);
  }

  /** Auto-delegate all pending tasks */
  delegateAll(): Result<DelegationResult[], Error> {
    const pendingTasks = this.taskQueue.getByStatus('pending');
    const results: DelegationResult[] = [];

    for (const task of pendingTasks) {
      const result = this.delegate(task);
      if (result.ok) {
        results.push(result.value);
      }
    }

    return Ok(results);
  }

  /** Get delegation history */
  getHistory(limit = 50): DelegationResult[] {
    return this.delegationHistory.slice(-limit);
  }

  /** Get delegation statistics */
  getStats(): { totalDelegations: number; agentDistribution: Record<string, number> } {
    const agentDistribution: Record<string, number> = {};
    for (const result of this.delegationHistory) {
      agentDistribution[result.agentName] = (agentDistribution[result.agentName] ?? 0) + 1;
    }
    return {
      totalDelegations: this.delegationHistory.length,
      agentDistribution,
    };
  }

  private recordDelegation(result: DelegationResult): void {
    this.delegationHistory.push(result);
    // Keep history manageable
    if (this.delegationHistory.length > 1000) {
      this.delegationHistory = this.delegationHistory.slice(-500);
    }
  }
}
