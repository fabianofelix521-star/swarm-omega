/**
 * SWARM-OMEGA — The most powerful multi-agent swarm runtime.
 * 
 * A production-grade framework for orchestrating AI agent swarms
 * that build systems, stores, games, apps, SaaS, and more.
 *
 * Compatible with: VSCode, Cursor, Windsurf, OpenClaw, Hermes Agent,
 * and any tool that supports REST APIs or WebSockets.
 */

// Core
export { SwarmRuntime } from './core/SwarmRuntime.js';
export type { SwarmStatus, SwarmState } from './core/SwarmRuntime.js';
export { EventBus } from './core/EventBus.js';
export type { EventEnvelope, EventHandler, EventBusConfig } from './core/EventBus.js';
export { AgentRegistry } from './core/AgentRegistry.js';
export type { AgentDescriptor } from './core/AgentRegistry.js';
export { TaskQueue } from './core/TaskQueue.js';
export type { Task, TaskPriority, TaskStatus } from './core/TaskQueue.js';
export { Result, Ok, Err, isOk, isErr } from './core/Result.js';
export { loadConfig } from './core/Config.js';
export type { SwarmConfig, LLMConfig, LLMProvider as LLMProviderType } from './core/Config.js';
export { Logger, initLogger, getLogger } from './core/Logger.js';

// Agents
export { BaseAgent } from './agents/BaseAgent.js';
export type { AgentState, AgentMessage, AgentContext, AgentResult } from './agents/BaseAgent.js';
export { SwarmCoordinator } from './agents/SwarmCoordinator.js';
export type { CoordinationStrategy, Conflict, ConflictResolution, SwarmExecutionPlan, ExecutionPhase } from './agents/SwarmCoordinator.js';
export { Blackboard } from './agents/Blackboard.js';
export type { BlackboardEntry } from './agents/Blackboard.js';

// LLM
export { LLMRouter } from './llm/LLMRouter.js';
export type { RouterConfig, ProviderHealth } from './llm/LLMRouter.js';
export { ClaudeAdapter } from './llm/ClaudeAdapter.js';
export { OpenAIAdapter } from './llm/OpenAIAdapter.js';
export { GeminiAdapter } from './llm/GeminiAdapter.js';
export { OllamaAdapter } from './llm/OllamaAdapter.js';
export type { LLMProvider, LLMRequest, LLMResponse, LLMMessage } from './llm/LLMProvider.js';

// Memory
export { ProjectMemory } from './memory/ProjectMemory.js';
export type { MemoryEntry, Project, Decision } from './memory/ProjectMemory.js';
export { ConversationMemory } from './memory/ConversationMemory.js';

// Orchestration
export { Pipeline } from './orchestration/Pipeline.js';
export type { PipelineStage, PipelineResult } from './orchestration/Pipeline.js';
export { ParallelSwarm } from './orchestration/ParallelSwarm.js';
export type { SwarmOptions, SwarmResult } from './orchestration/ParallelSwarm.js';
export { DelegationEngine } from './orchestration/DelegationEngine.js';
export type { DelegationRule, DelegationResult } from './orchestration/DelegationEngine.js';

// Tools
export { ToolRegistry } from './tools/ToolRegistry.js';
export type { ToolDefinition, ToolHandler } from './tools/ToolRegistry.js';
export { ShellTool } from './tools/ShellTool.js';
export { FileTool } from './tools/FileTool.js';

// Specialists
export { BackendAgent } from './specialists/BackendAgent.js';
export { FrontendAgent } from './specialists/FrontendAgent.js';
export { ArchitectAgent } from './specialists/ArchitectAgent.js';
export { QAAgent } from './specialists/QAAgent.js';
export { DevOpsAgent } from './specialists/DevOpsAgent.js';
export { DesignAgent } from './specialists/DesignAgent.js';

// API
export { APIServer } from './interfaces/API.js';
export type { APIServerConfig } from './interfaces/API.js';
