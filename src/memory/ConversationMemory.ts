/**
 * ConversationMemory — Short-term context window management.
 * Manages message history with automatic summarization.
 */

import { getLogger } from '../core/Logger.js';
import type { LLMMessage } from '../llm/LLMProvider.js';
import { estimateTokens } from '../llm/LLMProvider.js';

export interface Conversation {
  id: string;
  messages: LLMMessage[];
  summary: string;
  createdAt: number;
  updatedAt: number;
  metadata: Record<string, unknown>;
}

export interface ConversationMemoryConfig {
  maxMessages: number;
  maxTokens: number;
  summarizationThreshold: number;
}

const DEFAULT_CONFIG: ConversationMemoryConfig = {
  maxMessages: 100,
  maxTokens: 128000,
  summarizationThreshold: 0.8,
};

export class ConversationMemory {
  private conversations = new Map<string, Conversation>();
  private config: ConversationMemoryConfig;
  private logger = getLogger('ConversationMemory');

  constructor(config?: Partial<ConversationMemoryConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /** Create a new conversation */
  create(id: string, metadata?: Record<string, unknown>): Conversation {
    const conversation: Conversation = {
      id,
      messages: [],
      summary: '',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      metadata: metadata ?? {},
    };
    this.conversations.set(id, conversation);
    this.logger.info(`Conversation created: ${id}`);
    return conversation;
  }

  /** Add a message to a conversation */
  addMessage(conversationId: string, message: LLMMessage): void {
    const conversation = this.conversations.get(conversationId);
    if (!conversation) {
      this.logger.warn(`Conversation ${conversationId} not found`);
      return;
    }

    conversation.messages.push(message);
    conversation.updatedAt = Date.now();

    // Check if summarization is needed
    const tokenCount = this.estimateTokenCount(conversation);
    if (tokenCount > this.config.maxTokens * this.config.summarizationThreshold) {
      this.summarizeOlderMessages(conversation);
    }

    // Trim if over max messages
    if (conversation.messages.length > this.config.maxMessages) {
      const excess = conversation.messages.length - this.config.maxMessages;
      // Keep system messages, remove oldest non-system messages
      const systemMessages = conversation.messages.filter(m => m.role === 'system');
      const nonSystemMessages = conversation.messages.filter(m => m.role !== 'system');
      conversation.messages = [
        ...systemMessages,
        ...nonSystemMessages.slice(excess),
      ];
    }
  }

  /** Get messages for a conversation */
  getMessages(conversationId: string): LLMMessage[] {
    const conversation = this.conversations.get(conversationId);
    if (!conversation) return [];

    // If there's a summary, prepend it as a system message
    const messages: LLMMessage[] = [];
    if (conversation.summary) {
      messages.push({
        role: 'system',
        content: `[Previous conversation summary]: ${conversation.summary}`,
      });
    }
    messages.push(...conversation.messages);
    return messages;
  }

  /** Get a conversation */
  get(conversationId: string): Conversation | undefined {
    return this.conversations.get(conversationId);
  }

  /** List all conversations */
  list(): Conversation[] {
    return [...this.conversations.values()];
  }

  /** Delete a conversation */
  delete(conversationId: string): boolean {
    return this.conversations.delete(conversationId);
  }

  /** Clear all conversations */
  clear(): void {
    this.conversations.clear();
  }

  /** Get conversation stats */
  getStats(conversationId: string): { messageCount: number; tokenCount: number; hasSummary: boolean } {
    const conversation = this.conversations.get(conversationId);
    if (!conversation) return { messageCount: 0, tokenCount: 0, hasSummary: false };
    return {
      messageCount: conversation.messages.length,
      tokenCount: this.estimateTokenCount(conversation),
      hasSummary: !!conversation.summary,
    };
  }

  private estimateTokenCount(conversation: Conversation): number {
    return conversation.messages.reduce((sum, m) => sum + estimateTokens(m.content), 0);
  }

  private summarizeOlderMessages(conversation: Conversation): void {
    // Keep system messages and last N messages, summarize the rest
    const systemMessages = conversation.messages.filter(m => m.role === 'system');
    const nonSystemMessages = conversation.messages.filter(m => m.role !== 'system');

    const keepCount = Math.floor(this.config.maxMessages * 0.5);
    const toSummarize = nonSystemMessages.slice(0, -keepCount);
    const toKeep = nonSystemMessages.slice(-keepCount);

    if (toSummarize.length === 0) return;

    // Create summary from older messages
    const summaryParts = toSummarize.map(m => `${m.role}: ${m.content.slice(0, 200)}`).join('\n');
    conversation.summary = conversation.summary
      ? `${conversation.summary}\n\n[Additional context]: ${summaryParts}`
      : summaryParts;

    conversation.messages = [...systemMessages, ...toKeep];
    this.logger.info(`Summarized ${toSummarize.length} older messages in conversation ${conversation.id}`);
  }
}
