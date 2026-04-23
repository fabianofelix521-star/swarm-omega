/**
 * TaskQueue — Priority-based task queue with deadlock detection.
 * The heart of swarm coordination.
 */

import { nanoid } from 'nanoid';
import { Ok, Err, type Result } from './Result.js';

export type TaskPriority = 'critical' | 'high' | 'normal' | 'low' | 'background';
export type TaskStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled' | 'delegated';

export interface Task<T = unknown> {
  id: string;
  type: string;
  description: string;
  priority: TaskPriority;
  status: TaskStatus;
  payload: T;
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

const PRIORITY_WEIGHT: Record<TaskPriority, number> = {
  critical: 100,
  high: 75,
  normal: 50,
  low: 25,
  background: 10,
};

export class TaskQueue {
  private tasks = new Map<string, Task>();
  private pendingQueue: string[] = [];
  private runningTasks = new Set<string>();
  private completedTasks = new Map<string, Task>();
  private maxConcurrent: number;

  constructor(maxConcurrent = 10) {
    this.maxConcurrent = maxConcurrent;
  }

  /** Add a task to the queue */
  enqueue<T>(options: {
    type: string;
    description: string;
    priority?: TaskPriority;
    payload: T;
    requiredCapabilities: string[];
    parentTaskId?: string;
    dependencies?: string[];
    maxRetries?: number;
    timeout?: number;
  }): Result<string, Error> {
    const id = nanoid();
    const task: Task<T> = {
      id,
      type: options.type,
      description: options.description,
      priority: options.priority ?? 'normal',
      status: 'pending',
      payload: options.payload,
      requiredCapabilities: options.requiredCapabilities,
      parentTaskId: options.parentTaskId,
      childTaskIds: [],
      createdAt: Date.now(),
      retries: 0,
      maxRetries: options.maxRetries ?? 3,
      timeout: options.timeout ?? 300000,
      dependencies: options.dependencies ?? [],
    };

    if (options.parentTaskId) {
      const parent = this.tasks.get(options.parentTaskId);
      if (parent) {
        parent.childTaskIds.push(id);
      }
    }

    this.tasks.set(id, task);
    this.insertSorted(id);
    return Ok(id);
  }

  /** Get the next task that can be executed */
  dequeue(): Task | undefined {
    if (this.runningTasks.size >= this.maxConcurrent) return undefined;

    for (let i = 0; i < this.pendingQueue.length; i++) {
      const taskId = this.pendingQueue[i]!;
      const task = this.tasks.get(taskId)!;

      if (this.areDependenciesMet(task)) {
        this.pendingQueue.splice(i, 1);
        task.status = 'running';
        task.startedAt = Date.now();
        this.runningTasks.add(taskId);
        return task;
      }
    }

    return undefined;
  }

  /** Mark a task as completed */
  complete(taskId: string, result?: unknown): Result<void, Error> {
    const task = this.tasks.get(taskId);
    if (!task) return Err(new Error(`Task ${taskId} not found`));
    if (task.status !== 'running') return Err(new Error(`Task ${taskId} is not running`));

    task.status = 'completed';
    task.completedAt = Date.now();
    task.result = result;
    this.runningTasks.delete(taskId);
    this.completedTasks.set(taskId, task);
    return Ok(undefined);
  }

  /** Mark a task as failed */
  fail(taskId: string, error: string): Result<void, Error> {
    const task = this.tasks.get(taskId);
    if (!task) return Err(new Error(`Task ${taskId} not found`));

    if (task.retries < task.maxRetries) {
      task.retries++;
      task.status = 'pending';
      task.assignedAgent = undefined;
      this.runningTasks.delete(taskId);
      this.insertSorted(taskId);
      return Ok(undefined);
    }

    task.status = 'failed';
    task.error = error;
    task.completedAt = Date.now();
    this.runningTasks.delete(taskId);
    this.completedTasks.set(taskId, task);
    return Ok(undefined);
  }

  /** Cancel a task */
  cancel(taskId: string): Result<void, Error> {
    const task = this.tasks.get(taskId);
    if (!task) return Err(new Error(`Task ${taskId} not found`));
    if (task.status === 'completed' || task.status === 'failed') {
      return Err(new Error(`Task ${taskId} already ${task.status}`));
    }
    task.status = 'cancelled';
    task.completedAt = Date.now();
    this.runningTasks.delete(taskId);
    this.pendingQueue = this.pendingQueue.filter(id => id !== taskId);
    return Ok(undefined);
  }

  /** Assign a task to an agent */
  assign(taskId: string, agentId: string): Result<void, Error> {
    const task = this.tasks.get(taskId);
    if (!task) return Err(new Error(`Task ${taskId} not found`));
    task.assignedAgent = agentId;
    return Ok(undefined);
  }

  /** Get task by ID */
  get(taskId: string): Task | undefined {
    return this.tasks.get(taskId);
  }

  /** Get all tasks with a given status */
  getByStatus(status: TaskStatus): Task[] {
    return [...this.tasks.values()].filter(t => t.status === status);
  }

  /** Detect potential deadlocks */
  detectDeadlocks(): string[][] {
    const cycles: string[][] = [];
    const visited = new Set<string>();
    const recursionStack = new Set<string>();

    const dfs = (taskId: string, path: string[]): void => {
      if (recursionStack.has(taskId)) {
        const cycleStart = path.indexOf(taskId);
        if (cycleStart !== -1) {
          cycles.push(path.slice(cycleStart));
        }
        return;
      }
      if (visited.has(taskId)) return;

      visited.add(taskId);
      recursionStack.add(taskId);
      path.push(taskId);

      const task = this.tasks.get(taskId);
      if (task) {
        for (const depId of task.dependencies) {
          dfs(depId, [...path]);
        }
      }

      recursionStack.delete(taskId);
    };

    for (const taskId of this.tasks.keys()) {
      if (!visited.has(taskId)) {
        dfs(taskId, []);
      }
    }

    return cycles;
  }

  /** Get queue statistics */
  stats(): Record<TaskStatus, number> & { total: number; avgWaitTime: number } {
    const counts: Record<string, number> = {
      pending: 0, running: 0, completed: 0, failed: 0, cancelled: 0, delegated: 0,
    };
    let totalWaitTime = 0;
    let pendingCount = 0;

    for (const task of this.tasks.values()) {
      counts[task.status] = (counts[task.status] || 0) + 1;
      if (task.status === 'pending' || task.status === 'running') {
        totalWaitTime += Date.now() - task.createdAt;
        pendingCount++;
      }
    }

    return {
      ...counts,
      total: this.tasks.size,
      avgWaitTime: pendingCount > 0 ? totalWaitTime / pendingCount : 0,
    } as Record<TaskStatus, number> & { total: number; avgWaitTime: number };
  }

  private insertSorted(taskId: string): void {
    const task = this.tasks.get(taskId);
    if (!task) return;
    const weight = PRIORITY_WEIGHT[task.priority];

    let insertIdx = this.pendingQueue.length;
    for (let i = 0; i < this.pendingQueue.length; i++) {
      const existingTask = this.tasks.get(this.pendingQueue[i]!);
      if (existingTask && PRIORITY_WEIGHT[existingTask.priority] < weight) {
        insertIdx = i;
        break;
      }
    }
    this.pendingQueue.splice(insertIdx, 0, taskId);
  }

  private areDependenciesMet(task: Task): boolean {
    if (task.dependencies.length === 0) return true;
    return task.dependencies.every(depId => {
      const dep = this.tasks.get(depId);
      return dep && dep.status === 'completed';
    });
  }
}
