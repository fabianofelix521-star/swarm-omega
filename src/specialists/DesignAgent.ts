/**
 * DesignAgent — UX/UI, Tailwind, Figma-to-code specialist.
 * Creates beautiful, accessible interfaces.
 */

import { BaseAgent, type AgentResult } from '../agents/BaseAgent.js';
import type { LLMRouter } from '../llm/LLMRouter.js';
import { buildMessages } from '../llm/LLMProvider.js';

const DESIGN_SYSTEM_PROMPT = `You are a senior UX/UI designer and frontend developer.

Your expertise includes:
- Design systems and component libraries
- Tailwind CSS utility-first design
- Responsive and mobile-first layouts
- Accessibility (WCAG 2.1 AA)
- Animation and micro-interactions
- Color theory and typography
- Figma-to-code conversion
- Dark mode and theming
- Performance-optimized design

When designing:
1. Mobile-first responsive design
2. Consistent spacing scale (4px base)
3. Accessible color contrast (4.5:1 minimum)
4. Clear visual hierarchy
5. Smooth animations (200-300ms)
6. Dark mode support
7. Loading and error states
8. Keyboard navigation

Output complete Tailwind + React/Vue components. No placeholders.`;

export interface DesignTask {
  type: 'ui_component' | 'landing_page' | 'dashboard' | 'form' | 'design_system' | 'figma_to_code';
  description: string;
  framework?: string;
  style?: 'minimal' | 'bold' | 'corporate' | 'playful' | 'dark';
  requirements?: string[];
}

export class DesignAgent extends BaseAgent {
  private llmRouter: LLMRouter;

  constructor(llmRouter: LLMRouter) {
    super({
      name: 'DesignAgent',
      type: 'specialist',
      capabilities: ['design', 'ux', 'ui', 'tailwind', 'css', 'responsive', 'accessibility', 'figma'],
      priority: 75,
      maxConcurrent: 3,
    });
    this.llmRouter = llmRouter;
  }

  protected async run(task: unknown): Promise<AgentResult> {
    const designTask = task as DesignTask;
    const userMessage = this.formatTask(designTask);
    const messages = buildMessages(DESIGN_SYSTEM_PROMPT, userMessage);

    try {
      const response = await this.llmRouter.complete({
        messages,
        temperature: 0.6,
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
        confidence: 0.8,
        nextActions: ['review_accessibility', 'test_responsive', 'implement_dark_mode'],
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

  private formatTask(task: DesignTask): string {
    const parts = [`Task type: ${task.type}`, `Description: ${task.description}`];
    if (task.framework) parts.push(`Framework: ${task.framework}`);
    if (task.style) parts.push(`Style: ${task.style}`);
    if (task.requirements) parts.push(`Requirements:\n${task.requirements.map(r => `- ${r}`).join('\n')}`);
    parts.push('\nGenerate complete, beautiful, accessible components.');
    return parts.join('\n\n');
  }
}
