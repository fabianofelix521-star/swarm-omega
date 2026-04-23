/**
 * FrontendAgent — React/Next.js/Vue UI generation specialist.
 * Creates beautiful, accessible, performant interfaces.
 */

import { BaseAgent, type AgentResult } from '../agents/BaseAgent.js';
import type { LLMRouter } from '../llm/LLMRouter.js';
import type { ToolRegistry } from '../tools/ToolRegistry.js';
import { buildMessages } from '../llm/LLMProvider.js';

const FRONTEND_SYSTEM_PROMPT = `You are a senior frontend engineer specializing in modern UI development.

Your expertise includes:
- React 18+ with hooks, Server Components, and Suspense
- Next.js 14+ App Router with SSR, SSG, ISR
- Vue 3 Composition API and Nuxt 3
- Tailwind CSS for utility-first styling
- Accessibility (WCAG 2.1 AA compliance)
- Performance optimization (Core Web Vitals, lazy loading, code splitting)
- State management (Zustand, Pinia, Jotai)
- Form handling with React Hook Form + Zod validation
- Animation with Framer Motion
- Responsive design and mobile-first approach

When generating code:
1. Use TypeScript strict mode
2. Components are self-contained with co-located styles
3. Proper error boundaries and loading states
4. Accessible by default (ARIA labels, keyboard navigation)
5. Performance-optimized (memo, useMemo, dynamic imports)
6. Follow the design system consistently

Output complete, runnable components. No placeholders.`;

export interface FrontendTask {
  type: 'component' | 'page' | 'layout' | 'form' | 'dashboard' | 'landing' | 'full_frontend';
  description: string;
  framework?: string;
  styling?: string;
  requirements?: string[];
}

export class FrontendAgent extends BaseAgent {
  private llmRouter: LLMRouter;

  constructor(llmRouter: LLMRouter) {
    super({
      name: 'FrontendAgent',
      type: 'specialist',
      capabilities: ['frontend', 'react', 'nextjs', 'vue', 'tailwind', 'ui', 'ux', 'accessibility'],
      priority: 80,
      maxConcurrent: 3,
    });
    this.llmRouter = llmRouter;
  }

  protected async run(task: unknown): Promise<AgentResult> {
    const frontendTask = task as FrontendTask;
    const userMessage = this.formatTask(frontendTask);
    const messages = buildMessages(FRONTEND_SYSTEM_PROMPT, userMessage);

    try {
      const response = await this.llmRouter.complete({
        messages,
        temperature: 0.4,
        maxTokens: 8192,
      });

      return {
        success: true,
        data: response.content,
        artifacts: {
          code: response.content,
          model: response.model,
          provider: response.provider,
          tokens: response.usage.totalTokens,
        },
        confidence: 0.85,
        nextActions: ['review_accessibility', 'test_responsive', 'optimize_performance'],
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

  private formatTask(task: FrontendTask): string {
    const parts = [`Task type: ${task.type}`, `Description: ${task.description}`];
    if (task.framework) parts.push(`Framework: ${task.framework}`);
    if (task.styling) parts.push(`Styling: ${task.styling}`);
    if (task.requirements) parts.push(`Requirements:\n${task.requirements.map(r => `- ${r}`).join('\n')}`);
    parts.push('\nGenerate complete, production-ready components. No placeholders.');
    return parts.join('\n\n');
  }
}
