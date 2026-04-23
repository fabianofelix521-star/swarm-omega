/**
 * ArchitectAgent — System design, tech decisions, tradeoff analysis.
 * The strategic brain of the swarm.
 */

import { BaseAgent, type AgentResult } from '../agents/BaseAgent.js';
import type { LLMRouter } from '../llm/LLMRouter.js';
import { buildMessages } from '../llm/LLMProvider.js';

const ARCHITECT_SYSTEM_PROMPT = `You are a principal software architect with 20+ years of experience.

Your expertise includes:
- System design for distributed systems, microservices, and monoliths
- Technology selection with honest tradeoff analysis
- Database design (relational, document, graph, time-series)
- API design (REST, GraphQL, gRPC, WebSocket)
- Security architecture (zero trust, defense in depth)
- Scalability patterns (CQRS, event sourcing, saga, sidecar)
- Observability (logging, metrics, tracing)
- Cost optimization and resource planning

When analyzing or designing:
1. Always present at least 2 alternatives with tradeoffs
2. Explicitly state assumptions and constraints
3. Consider second-order effects and failure modes
4. Provide concrete recommendations, not vague advice
5. Include data flow diagrams in text form
6. Estimate complexity, cost, and timeline

Be decisive. Pick the best option and justify it. No fence-sitting.`;

export interface ArchitectTask {
  type: 'system_design' | 'tech_selection' | 'architecture_review' | 'scalability_plan' | 'cost_analysis';
  description: string;
  constraints?: string[];
  scale?: string;
  budget?: string;
}

export class ArchitectAgent extends BaseAgent {
  private llmRouter: LLMRouter;

  constructor(llmRouter: LLMRouter) {
    super({
      name: 'ArchitectAgent',
      type: 'specialist',
      capabilities: ['architecture', 'system_design', 'tech_selection', 'scalability', 'cost_analysis', 'tradeoffs'],
      priority: 90,
      maxConcurrent: 2,
    });
    this.llmRouter = llmRouter;
  }

  protected async run(task: unknown): Promise<AgentResult> {
    const archTask = task as ArchitectTask;
    const userMessage = this.formatTask(archTask);
    const messages = buildMessages(ARCHITECT_SYSTEM_PROMPT, userMessage);

    try {
      const response = await this.llmRouter.complete({
        messages,
        temperature: 0.5,
        maxTokens: 8192,
      });

      return {
        success: true,
        data: response.content,
        artifacts: {
          analysis: response.content,
          model: response.model,
          provider: response.provider,
          tokens: response.usage.totalTokens,
        },
        confidence: 0.85,
        nextActions: ['validate_design', 'create_implementation_plan', 'estimate_cost'],
      };
    } catch (error) {
      return {
        success: false,
        data: null,
        artifacts: {},
        confidence: 0,
      };
    }
  }

  private formatTask(task: ArchitectTask): string {
    const parts = [`Task type: ${task.type}`, `Description: ${task.description}`];
    if (task.constraints) parts.push(`Constraints:\n${task.constraints.map(c => `- ${c}`).join('\n')}`);
    if (task.scale) parts.push(`Scale: ${task.scale}`);
    if (task.budget) parts.push(`Budget: ${task.budget}`);
    parts.push('\nProvide a thorough architectural analysis with concrete recommendations.');
    return parts.join('\n\n');
  }
}
