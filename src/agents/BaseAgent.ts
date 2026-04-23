/**
 * BaseAgent — Abstract base class for all swarm agents.
 * Provides lifecycle hooks, message handling, and state machine.
 */

import { nanoid } from 'nanoid';
import type { EventBus } from '../core/EventBus.js';
import type { AgentDescriptor } from '../core/AgentRegistry.js';
import { getLogger } from '../core/Logger.js';

export type AgentState = 'idle' | 'thinking' | 'executing' | 'waiting' | 'completed' | 'failed';

export interface AgentMessage {
  id: string;
  from: string;
  to: string;
  type: string;
  payload: unknown;
  timestamp: number;
  correlationId?: string;
}

export interface AgentContext {
  task: unknown;
  blackboard: Map<string, unknown>;
  memory: Map<string, unknown>;
  eventBus: EventBus;
}

export interface AgentResult {
  success: boolean;
  data: unknown;
  artifacts: Record<string, unknown>;
  nextActions?: string[];
  confidence: number;
}

export abstract class BaseAgent {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly capabilities: string[];
  readonly priority: number;
  readonly maxConcurrent: number;

  private state: AgentState = 'idle';
  private startTime = 0;
  private executionCount = 0;
  private failureCount = 0;
  private lastResult: AgentResult | null = null;
  private messageQueue: AgentMessage[] = [];
  private logger = getLogger('BaseAgent');

  protected eventBus: EventBus | null = null;
  protected blackboard: Map<string, unknown> = new Map();

  constructor(descriptor: Partial<AgentDescriptor> & { name: string; type: string }) {
    this.id = descriptor.id ?? nanoid();
    this.name = descriptor.name;
    this.type = descriptor.type;
    this.capabilities = descriptor.capabilities ?? [];
    this.priority = descriptor.priority ?? 50;
    this.maxConcurrent = descriptor.maxConcurrent ?? 5;
  }

  /** Get current agent state */
  getState(): AgentState {
    return this.state;
  }

  /** Get agent descriptor for registry */
  getDescriptor(): AgentDescriptor {
    return {
      id: this.id,
      name: this.name,
      type: this.type,
      capabilities: this.capabilities,
      priority: this.priority,
      maxConcurrent: this.maxConcurrent,
      currentLoad: this.executionCount,
      metadata: {
        executionCount: this.executionCount,
        failureCount: this.failureCount,
        lastState: this.state,
      },
    };
  }

  /** Initialize agent with event bus */
  initialize(eventBus: EventBus): void {
    this.eventBus = eventBus;
    this.blackboard = new Map();

    // Subscribe to messages directed at this agent
    this.eventBus.on(`agent:message:${this.id}`, (envelope) => {
      const msg = envelope.payload as AgentMessage;
      this.handleMessage(msg);
    });

    // Subscribe to execution requests
    this.eventBus.on('agent:execute', (envelope) => {
      const payload = envelope.payload as {
        taskId: string;
        agentId: string;
        task: unknown;
        resolve: (value: unknown) => void;
        reject: (error: Error) => void;
      };
      if (payload.agentId === this.id) {
        this.execute(payload.task, payload.resolve, payload.reject);
      }
    });

    this.onInitialize();
    this.logger.info(`Agent ${this.name} (${this.id}) initialized`);
  }

  /** Execute a task — main lifecycle method */
  async execute(
    task: unknown,
    resolve: (value: unknown) => void,
    reject: (error: Error) => void
  ): Promise<void> {
    this.state = 'thinking';
    this.startTime = Date.now();
    this.executionCount++;

    try {
      // Pre-execution hook
      await this.beforeExecute(task);

      // Main execution
      this.state = 'executing';
      const result = await this.run(task);

      // Post-execution hook
      this.state = 'waiting';
      await this.afterExecute(task, result);

      this.lastResult = result;
      this.state = 'completed';

      this.eventBus?.emit('agent:completed', {
        agentId: this.id,
        result,
        duration: Date.now() - this.startTime,
      }, this.id);

      resolve(result);
    } catch (error) {
      this.failureCount++;
      this.state = 'failed';

      const agentResult: AgentResult = {
        success: false,
        data: null,
        artifacts: {},
        confidence: 0,
      };

      this.lastResult = agentResult;

      this.eventBus?.emit('agent:failed', {
        agentId: this.id,
        error: error instanceof Error ? error.message : String(error),
        duration: Date.now() - this.startTime,
      }, this.id);

      reject(error instanceof Error ? error : new Error(String(error)));
    } finally {
      this.state = 'idle';
    }
  }

  /** Handle incoming message */
  handleMessage(message: AgentMessage): void {
    this.messageQueue.push(message);
    this.onMessage(message);
  }

  /** Send message to another agent */
  sendMessage(to: string, type: string, payload: unknown, correlationId?: string): void {
    const message: AgentMessage = {
      id: nanoid(),
      from: this.id,
      to,
      type,
      payload,
      timestamp: Date.now(),
      correlationId,
    };
    this.eventBus?.emit(`agent:message:${to}`, message, this.id);
  }

  /** Write to shared blackboard */
  writeBlackboard(key: string, value: unknown): void {
    this.blackboard.set(key, value);
    this.eventBus?.emit('blackboard:write', {
      agentId: this.id,
      key,
      value,
    }, this.id);
  }

  /** Read from shared blackboard */
  readBlackboard(key: string): unknown {
    return this.blackboard.get(key);
  }

  /** Get execution statistics */
  getStats(): Record<string, unknown> {
    return {
      id: this.id,
      name: this.name,
      type: this.type,
      state: this.state,
      executionCount: this.executionCount,
      failureCount: this.failureCount,
      successRate: this.executionCount > 0
        ? (this.executionCount - this.failureCount) / this.executionCount
        : 0,
      lastResult: this.lastResult?.success ?? null,
    };
  }

  // === Lifecycle hooks — override in subclasses ===

  /** Called when agent is initialized */
  protected onInitialize(): void {}

  /** Called before task execution */
  protected async beforeExecute(task: unknown): Promise<void> {
    this.logger.debug(`Agent ${this.name} starting task execution`);
  }

  /** Main execution logic — MUST be implemented by subclasses */
  protected abstract run(task: unknown): Promise<AgentResult>;

  /** Called after task execution */
  protected async afterExecute(task: unknown, result: AgentResult): Promise<void> {
    this.logger.debug(`Agent ${this.name} completed task: success=${result.success}`);
  }

  /** Called when a message is received */
  protected onMessage(message: AgentMessage): void {
    this.logger.debug(`Agent ${this.name} received message: ${message.type}`);
  }

  /** Called on shutdown */
  async shutdown(): Promise<void> {
    this.state = 'idle';
    this.messageQueue = [];
    this.logger.info(`Agent ${this.name} shut down`);
  }
}
