/**
 * EventBus — Type-safe pub/sub with wildcard support.
 * Central nervous system of the swarm.
 */

import { EventEmitter } from 'node:events';
import { nanoid } from 'nanoid';
import type { Result } from './Result.js';
import { Ok, Err } from './Result.js';

export type EventMap = Record<string, unknown>;

export interface EventEnvelope<T = unknown> {
  id: string;
  type: string;
  payload: T;
  timestamp: number;
  source: string;
  correlationId?: string;
}

export type EventHandler<T = unknown> = (event: EventEnvelope<T>) => void | Promise<void>;

export interface EventBusConfig {
  maxListeners?: number;
  wildcardPattern?: string;
  enableHistory?: boolean;
  historySize?: number;
}

const DEFAULT_CONFIG: Required<EventBusConfig> = {
  maxListeners: 200,
  wildcardPattern: '*',
  enableHistory: true,
  historySize: 1000,
};

export class EventBus {
  private emitter = new EventEmitter();
  private history: EventEnvelope[] = [];
  private config: Required<EventBusConfig>;
  private handlerIds = new Map<string, { type: string; handler: EventHandler }>();

  constructor(config: EventBusConfig = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.emitter.setMaxListeners(this.config.maxListeners);
  }

  /** Emit an event to all subscribers */
  emit<T>(type: string, payload: T, source: string, correlationId?: string): Result<void, Error> {
    const envelope: EventEnvelope<T> = {
      id: nanoid(),
      type,
      payload,
      timestamp: Date.now(),
      source,
      correlationId,
    };

    if (this.config.enableHistory) {
      this.history.push(envelope as EventEnvelope);
      if (this.history.length > this.config.historySize) {
        this.history.shift();
      }
    }

    try {
      this.emitter.emit(type, envelope);
      // Also emit to wildcard listeners
      if (type !== this.config.wildcardPattern) {
        this.emitter.emit(this.config.wildcardPattern, envelope);
      }
      return Ok(undefined);
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /** Subscribe to an event type */
  on<T>(type: string, handler: EventHandler<T>): string {
    const id = nanoid();
    const wrappedHandler = (envelope: EventEnvelope) => {
      handler(envelope as EventEnvelope<T>);
    };
    this.handlerIds.set(id, { type, handler: wrappedHandler });
    this.emitter.on(type, wrappedHandler);
    return id;
  }

  /** Subscribe to all events (wildcard) */
  onAll(handler: EventHandler): string {
    return this.on(this.config.wildcardPattern, handler);
  }

  /** Subscribe once */
  once<T>(type: string, handler: EventHandler<T>): string {
    const id = nanoid();
    const wrappedHandler = (envelope: EventEnvelope) => {
      handler(envelope as EventEnvelope<T>);
      this.handlerIds.delete(id);
    };
    this.handlerIds.set(id, { type, handler: wrappedHandler });
    this.emitter.once(type, wrappedHandler);
    return id;
  }

  /** Unsubscribe by handler ID */
  off(handlerId: string): Result<void, Error> {
    const entry = this.handlerIds.get(handlerId);
    if (!entry) return Err(new Error(`Handler ${handlerId} not found`));
    this.emitter.removeListener(entry.type, entry.handler);
    this.handlerIds.delete(handlerId);
    return Ok(undefined);
  }

  /** Remove all listeners for an event type */
  removeAllListeners(type?: string): void {
    this.emitter.removeAllListeners(type);
    if (type) {
      for (const [id, entry] of this.handlerIds) {
        if (entry.type === type) this.handlerIds.delete(id);
      }
    } else {
      this.handlerIds.clear();
    }
  }

  /** Get event history */
  getHistory(type?: string): EventEnvelope[] {
    if (!type) return [...this.history];
    return this.history.filter(e => e.type === type);
  }

  /** Get listener count for a type */
  listenerCount(type: string): number {
    return this.emitter.listenerCount(type);
  }

  /** Destroy the bus */
  destroy(): void {
    this.removeAllListeners();
    this.history = [];
  }
}
