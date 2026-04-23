/**
 * SwarmRuntime — The master orchestrator.
 * Manages the full lifecycle of the agent swarm.
 */

import { EventBus } from './EventBus.js';
import { AgentRegistry } from './AgentRegistry.js';
import { TaskQueue } from './TaskQueue.js';
import { type SwarmConfig, loadConfig } from './Config.js';
import { Ok, Err, type Result } from './Result.js';
import { getLogger } from './Logger.js';

export type SwarmStatus = 'initializing' | 'ready' | 'running' | 'paused' | 'shutting_down' | 'terminated';

export interface SwarmState {
  status: SwarmStatus;
  uptime: number;
  tasksCompleted: number;
  tasksFailed: number;
  activeAgents: number;
  totalAgents: number;
}

export class SwarmRuntime {
  private config: SwarmConfig;
  private status: SwarmStatus = 'initializing';
  private startTime = 0;
  private tasksCompleted = 0;
  private tasksFailed = 0;
  readonly eventBus: EventBus;
  readonly agentRegistry: AgentRegistry;
  readonly taskQueue: TaskQueue;
  private logger = getLogger('SwarmRuntime');
  private shutdownRequested = false;
  private processingInterval: ReturnType<typeof setInterval> | null = null;

  constructor(configOverrides?: Partial<SwarmConfig>) {
    const configResult = loadConfig(configOverrides);
    if (!configResult.ok) throw configResult.error;
    this.config = configResult.value;

    this.eventBus = new EventBus({
      enableHistory: true,
      historySize: 2000,
    });
    this.agentRegistry = new AgentRegistry();
    this.taskQueue = new TaskQueue(this.config.agents.maxConcurrent);
  }

  /** Initialize the runtime */
  async initialize(): Promise<Result<void, Error>> {
    try {
      this.logger.info('Initializing SwarmRuntime...');
      this.status = 'ready';
      this.startTime = Date.now();

      this.eventBus.emit('swarm:initialized', {
        config: this.config.name,
        timestamp: Date.now(),
      }, 'SwarmRuntime');

      this.logger.info(`SwarmRuntime initialized: ${this.config.name} v${this.config.version}`);
      return Ok(undefined);
    } catch (error) {
      this.status = 'terminated';
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /** Start processing tasks */
  async start(): Promise<Result<void, Error>> {
    if (this.status !== 'ready' && this.status !== 'paused') {
      return Err(new Error(`Cannot start from status: ${this.status}`));
    }

    this.status = 'running';
    this.shutdownRequested = false;

    this.eventBus.emit('swarm:started', { timestamp: Date.now() }, 'SwarmRuntime');
    this.logger.info('SwarmRuntime started — processing tasks');

    // Start the task processing loop
    this.processingInterval = setInterval(() => this.processNextTask(), 100);

    return Ok(undefined);
  }

  /** Pause task processing */
  async pause(): Promise<Result<void, Error>> {
    if (this.status !== 'running') {
      return Err(new Error(`Cannot pause from status: ${this.status}`));
    }

    this.status = 'paused';
    if (this.processingInterval) {
      clearInterval(this.processingInterval);
      this.processingInterval = null;
    }

    this.eventBus.emit('swarm:paused', { timestamp: Date.now() }, 'SwarmRuntime');
    this.logger.info('SwarmRuntime paused');
    return Ok(undefined);
  }

  /** Graceful shutdown */
  async shutdown(): Promise<Result<void, Error>> {
    if (this.status === 'terminated') return Ok(undefined);

    this.status = 'shutting_down';
    this.shutdownRequested = true;

    if (this.processingInterval) {
      clearInterval(this.processingInterval);
      this.processingInterval = null;
    }

    // Wait for running tasks to complete (with timeout)
    const timeout = 30000;
    const start = Date.now();
    while (this.taskQueue.getByStatus('running').length > 0 && Date.now() - start < timeout) {
      await new Promise(resolve => setTimeout(resolve, 500));
    }

    this.status = 'terminated';
    this.eventBus.emit('swarm:shutdown', {
      tasksCompleted: this.tasksCompleted,
      tasksFailed: this.tasksFailed,
      uptime: Date.now() - this.startTime,
    }, 'SwarmRuntime');

    this.eventBus.destroy();
    this.logger.info('SwarmRuntime shut down');
    return Ok(undefined);
  }

  /** Submit a task to the swarm */
  submitTask(options: {
    type: string;
    description: string;
    priority?: 'critical' | 'high' | 'normal' | 'low' | 'background';
    payload: unknown;
    requiredCapabilities: string[];
    dependencies?: string[];
  }): Result<string, Error> {
    const result = this.taskQueue.enqueue({
      type: options.type,
      description: options.description,
      priority: options.priority ?? 'normal',
      payload: options.payload,
      requiredCapabilities: options.requiredCapabilities,
      dependencies: options.dependencies,
    });

    if (result.ok) {
      this.eventBus.emit('task:submitted', { taskId: result.value, type: options.type }, 'SwarmRuntime');
    }

    return result;
  }

  /** Get current swarm state */
  getState(): SwarmState {
    return {
      status: this.status,
      uptime: this.startTime ? Date.now() - this.startTime : 0,
      tasksCompleted: this.tasksCompleted,
      tasksFailed: this.tasksFailed,
      activeAgents: this.agentRegistry.list().filter(a => a.currentLoad > 0).length,
      totalAgents: this.agentRegistry.list().length,
    };
  }

  /** Get the configuration */
  getConfig(): SwarmConfig {
    return { ...this.config };
  }

  /** Process the next available task */
  private processNextTask(): void {
    if (this.shutdownRequested) return;

    const task = this.taskQueue.dequeue();
    if (!task) return;

    const bestAgent = this.agentRegistry.findBest(task.requiredCapabilities);
    if (!bestAgent) {
      this.taskQueue.fail(task.id, `No agent found for capabilities: ${task.requiredCapabilities.join(', ')}`);
      this.tasksFailed++;
      this.logger.warn(`No agent for task ${task.id}: ${task.requiredCapabilities.join(', ')}`);
      return;
    }

    this.taskQueue.assign(task.id, bestAgent.id);
    this.agentRegistry.updateLoad(bestAgent.id, 1);

    this.eventBus.emit('task:assigned', {
      taskId: task.id,
      agentId: bestAgent.id,
    }, 'SwarmRuntime');

    // Execute asynchronously
    this.executeTask(task, bestAgent.id).catch((error: unknown) => {
      this.logger.error(`Task ${task.id} execution error: ${String(error)}`);
    });
  }

  /** Execute a task via the assigned agent */
  private async executeTask(task: Task, agentId: string): Promise<void> {
    const agentResult = this.agentRegistry.create(agentId);
    if (!agentResult.ok) {
      this.taskQueue.fail(task.id, `Failed to create agent: ${agentResult.error?.message}`);
      this.tasksFailed++;
      return;
    }

    this.eventBus.emit('task:started', {
      taskId: task.id,
      agentId,
      timestamp: Date.now(),
    }, 'SwarmRuntime');

    try {
      // The agent's execute method is called via the event bus
      // This allows agents to be decoupled from the runtime
      const result = await new Promise<unknown>((resolve, reject) => {
        const timeoutId = setTimeout(() => {
          reject(new Error(`Task ${task.id} timed out after ${task.timeout}ms`));
        }, task.timeout);

        this.eventBus.emit('agent:execute', {
          taskId: task.id,
          agentId,
          task,
          resolve: (value: unknown) => {
            clearTimeout(timeoutId);
            resolve(value);
          },
          reject: (error: Error) => {
            clearTimeout(timeoutId);
            reject(error);
          },
        }, 'SwarmRuntime');
      });

      this.taskQueue.complete(task.id, result);
      this.tasksCompleted++;
      this.agentRegistry.updateLoad(agentId, -1);

      this.eventBus.emit('task:completed', {
        taskId: task.id,
        agentId,
        result,
      }, 'SwarmRuntime');
    } catch (error) {
      this.taskQueue.fail(task.id, error instanceof Error ? error.message : String(error));
      this.tasksFailed++;
      this.agentRegistry.updateLoad(agentId, -1);

      this.eventBus.emit('task:failed', {
        taskId: task.id,
        agentId,
        error: error instanceof Error ? error.message : String(error),
      }, 'SwarmRuntime');
    }
  }
}

// Import Task type locally to avoid circular dependency
interface Task {
  id: string;
  type: string;
  description: string;
  priority: string;
  status: string;
  payload: unknown;
  requiredCapabilities: string[];
  assignedAgent?: string;
  parentTaskId?: string;
  childTaskIds: string[];
  createdAt: number;
  startedAt?: number;
  completedAt?: number;
  result?: unknown;
  error?: string;
  retries: number;
  maxRetries: number;
  timeout: number;
  dependencies: string[];
}
