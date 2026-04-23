/**
 * Core module — Public API
 */

export { Result, Ok, Err, isOk, isErr, mapOk, mapErr, andThen, unwrap, unwrapOr, combine } from './Result.js';
export type { Result as ResultType } from './Result.js';

export { EventBus } from './EventBus.js';
export type { EventEnvelope, EventHandler, EventBusConfig } from './EventBus.js';

export { AgentRegistry } from './AgentRegistry.js';
export type { AgentDescriptor, AgentRegistration } from './AgentRegistry.js';

export { TaskQueue } from './TaskQueue.js';
export type { Task, TaskPriority, TaskStatus } from './TaskQueue.js';

export { SwarmRuntime } from './SwarmRuntime.js';
export type { SwarmStatus, SwarmState } from './SwarmRuntime.js';

export { loadConfig } from './Config.js';
export type { SwarmConfig, LLMConfig, AgentConfig, MemoryConfig, ServerConfig, LLMProvider } from './Config.js';

export { Logger, initLogger, getLogger } from './Logger.js';
export type { LogLevel, LoggerConfig } from './Logger.js';
