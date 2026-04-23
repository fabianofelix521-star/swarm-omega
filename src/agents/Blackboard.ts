/**
 * Blackboard — Shared memory pattern for inter-agent communication.
 * Agents read/write structured state through this central store.
 */

import { EventBus } from '../core/EventBus.js';
import { getLogger } from '../core/Logger.js';

export interface BlackboardEntry {
  key: string;
  value: unknown;
  writtenBy: string;
  writtenAt: number;
  version: number;
  ttl?: number;
  tags: string[];
}

export interface BlackboardSubscription {
  id: string;
  pattern: string;
  callback: (entry: BlackboardEntry) => void;
}

export class Blackboard {
  private store = new Map<string, BlackboardEntry>();
  private subscriptions: BlackboardSubscription[] = [];
  private eventBus: EventBus;
  private logger = getLogger('Blackboard');
  private versionCounter = 0;

  constructor(eventBus: EventBus) {
    this.eventBus = eventBus;

    // Listen for blackboard write events from agents
    this.eventBus.on('blackboard:write', (envelope) => {
      const { agentId, key, value } = envelope.payload as {
        agentId: string;
        key: string;
        value: unknown;
      };
      this.write(key, value, agentId);
    });
  }

  /** Write a value to the blackboard */
  write(key: string, value: unknown, writtenBy: string, tags: string[] = []): BlackboardEntry {
    const existing = this.store.get(key);
    const version = existing ? existing.version + 1 : 1;

    const entry: BlackboardEntry = {
      key,
      value,
      writtenBy,
      writtenAt: Date.now(),
      version,
      tags,
    };

    this.store.set(key, entry);
    this.versionCounter++;

    // Notify subscribers
    for (const sub of this.subscriptions) {
      if (this.matchesPattern(key, sub.pattern)) {
        try {
          sub.callback(entry);
        } catch (error) {
          this.logger.error(`Blackboard subscription error for ${sub.id}: ${String(error)}`);
        }
      }
    }

    this.eventBus.emit('blackboard:updated', {
      key,
      version,
      writtenBy,
    }, 'Blackboard');

    return entry;
  }

  /** Read a value from the blackboard */
  read(key: string): BlackboardEntry | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;

    // Check TTL
    if (entry.ttl && Date.now() - entry.writtenAt > entry.ttl) {
      this.store.delete(key);
      return undefined;
    }

    return entry;
  }

  /** Read a value with a default */
  readOrDefault<T>(key: string, defaultValue: T): T {
    const entry = this.read(key);
    return entry ? (entry.value as T) : defaultValue;
  }

  /** Delete a value from the blackboard */
  delete(key: string): boolean {
    const deleted = this.store.delete(key);
    if (deleted) {
      this.eventBus.emit('blackboard:deleted', { key }, 'Blackboard');
    }
    return deleted;
  }

  /** Check if a key exists */
  has(key: string): boolean {
    return this.store.has(key);
  }

  /** Get all entries matching a tag */
  findByTag(tag: string): BlackboardEntry[] {
    return [...this.store.values()].filter(entry => entry.tags.includes(tag));
  }

  /** Get all entries written by an agent */
  findByAgent(agentId: string): BlackboardEntry[] {
    return [...this.store.values()].filter(entry => entry.writtenBy === agentId);
  }

  /** Subscribe to changes matching a pattern */
  subscribe(pattern: string, callback: (entry: BlackboardEntry) => void): string {
    const id = `sub_${this.versionCounter}_${Date.now()}`;
    this.subscriptions.push({ id, pattern, callback });
    return id;
  }

  /** Unsubscribe from changes */
  unsubscribe(subscriptionId: string): boolean {
    const index = this.subscriptions.findIndex(s => s.id === subscriptionId);
    if (index === -1) return false;
    this.subscriptions.splice(index, 1);
    return true;
  }

  /** Get all keys */
  keys(): string[] {
    return [...this.store.keys()];
  }

  /** Get all entries */
  entries(): BlackboardEntry[] {
    return [...this.store.values()];
  }

  /** Clear the blackboard */
  clear(): void {
    this.store.clear();
    this.subscriptions = [];
    this.eventBus.emit('blackboard:cleared', {}, 'Blackboard');
  }

  /** Get blackboard statistics */
  stats(): { totalEntries: number; totalVersions: number; entriesByAgent: Record<string, number> } {
    const entriesByAgent: Record<string, number> = {};
    for (const entry of this.store.values()) {
      entriesByAgent[entry.writtenBy] = (entriesByAgent[entry.writtenBy] ?? 0) + 1;
    }
    return {
      totalEntries: this.store.size,
      totalVersions: this.versionCounter,
      entriesByAgent,
    };
  }

  /** Export blackboard state */
  export(): Record<string, unknown> {
    const state: Record<string, unknown> = {};
    for (const [key, entry] of this.store) {
      state[key] = entry.value;
    }
    return state;
  }

  /** Import blackboard state */
  import(state: Record<string, unknown>, writtenBy: string): void {
    for (const [key, value] of Object.entries(state)) {
      this.write(key, value, writtenBy);
    }
  }

  /** Pattern matching for subscriptions */
  private matchesPattern(key: string, pattern: string): boolean {
    if (pattern === '*') return true;
    if (pattern.endsWith('*')) {
      return key.startsWith(pattern.slice(0, -1));
    }
    if (pattern.startsWith('*')) {
      return key.endsWith(pattern.slice(1));
    }
    return key === pattern;
  }
}
