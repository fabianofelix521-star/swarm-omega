/**
 * Agents module — Public API
 */

export { BaseAgent } from './BaseAgent.js';
export type { AgentState, AgentMessage, AgentContext, AgentResult } from './BaseAgent.js';

export { SwarmCoordinator, DefaultCoordinationStrategy } from './SwarmCoordinator.js';
export type { CoordinationStrategy, Conflict, ConflictResolution, SwarmExecutionPlan, ExecutionPhase } from './SwarmCoordinator.js';

export { Blackboard } from './Blackboard.js';
export type { BlackboardEntry, BlackboardSubscription } from './Blackboard.js';
