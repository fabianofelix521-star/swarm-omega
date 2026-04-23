/**
 * AgentRegistry — Dynamic agent registration and discovery.
 * Agents register capabilities; the coordinator finds the best fit.
 */

import { Ok, Err, type Result } from './Result.js';

export interface AgentDescriptor {
  id: string;
  name: string;
  type: string;
  capabilities: string[];
  priority: number;
  maxConcurrent: number;
  currentLoad: number;
  metadata: Record<string, unknown>;
}

export interface AgentRegistration {
  descriptor: AgentDescriptor;
  factory: () => unknown;
}

export class AgentRegistry {
  private agents = new Map<string, AgentRegistration>();
  private capabilityIndex = new Map<string, Set<string>>();

  /** Register an agent type */
  register(descriptor: AgentDescriptor, factory: () => unknown): Result<void, Error> {
    if (this.agents.has(descriptor.id)) {
      return Err(new Error(`Agent ${descriptor.id} already registered`));
    }

    this.agents.set(descriptor.id, { descriptor, factory });

    for (const cap of descriptor.capabilities) {
      if (!this.capabilityIndex.has(cap)) {
        this.capabilityIndex.set(cap, new Set());
      }
      this.capabilityIndex.get(cap)!.add(descriptor.id);
    }

    return Ok(undefined);
  }

  /** Unregister an agent type */
  unregister(agentId: string): Result<void, Error> {
    const registration = this.agents.get(agentId);
    if (!registration) {
      return Err(new Error(`Agent ${agentId} not found`));
    }

    for (const cap of registration.descriptor.capabilities) {
      this.capabilityIndex.get(cap)?.delete(agentId);
      if (this.capabilityIndex.get(cap)?.size === 0) {
        this.capabilityIndex.delete(cap);
      }
    }

    this.agents.delete(agentId);
    return Ok(undefined);
  }

  /** Get agent descriptor by ID */
  get(agentId: string): AgentDescriptor | undefined {
    return this.agents.get(agentId)?.descriptor;
  }

  /** Create an instance of a registered agent */
  create(agentId: string): Result<unknown, Error> {
    const registration = this.agents.get(agentId);
    if (!registration) {
      return Err(new Error(`Agent ${agentId} not found`));
    }
    try {
      const instance = registration.factory();
      return Ok(instance);
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /** Find agents that have ALL specified capabilities */
  findByCapabilities(capabilities: string[]): AgentDescriptor[] {
    if (capabilities.length === 0) return this.list();

    const candidateSets = capabilities.map(cap => {
      const agentIds = this.capabilityIndex.get(cap);
      return agentIds ? [...agentIds] : [];
    });

    if (candidateSets.some(s => s.length === 0)) return [];

    const intersection = candidateSets.reduce((a, b) =>
      a.filter(id => b.includes(id))
    );

    return intersection
      .map(id => this.agents.get(id)!.descriptor)
      .sort((a, b) => b.priority - a.priority);
  }

  /** Find best agent for a task based on capabilities and current load */
  findBest(capabilities: string[]): AgentDescriptor | undefined {
    const candidates = this.findByCapabilities(capabilities);
    if (candidates.length === 0) return undefined;

    return candidates.reduce((best, candidate) => {
      const bestLoad = best.currentLoad / best.maxConcurrent;
      const candidateLoad = candidate.currentLoad / candidate.maxConcurrent;
      if (candidateLoad < bestLoad) return candidate;
      if (candidateLoad === bestLoad && candidate.priority > best.priority) return candidate;
      return best;
    });
  }

  /** List all registered agents */
  list(): AgentDescriptor[] {
    return [...this.agents.values()].map(r => r.descriptor);
  }

  /** Update agent load */
  updateLoad(agentId: string, delta: number): Result<void, Error> {
    const registration = this.agents.get(agentId);
    if (!registration) return Err(new Error(`Agent ${agentId} not found`));
    registration.descriptor.currentLoad = Math.max(0, registration.descriptor.currentLoad + delta);
    return Ok(undefined);
  }

  /** Get all unique capabilities across all agents */
  getAllCapabilities(): string[] {
    return [...this.capabilityIndex.keys()];
  }

  /** Clear the registry */
  clear(): void {
    this.agents.clear();
    this.capabilityIndex.clear();
  }
}
