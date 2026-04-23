/**
 * QAAgent — Testing, code review, security audit specialist.
 * The quality gatekeeper of the swarm.
 */

import { BaseAgent, type AgentResult } from '../agents/BaseAgent.js';
import type { LLMRouter } from '../llm/LLMRouter.js';
import { buildMessages } from '../llm/LLMProvider.js';

const QA_SYSTEM_PROMPT = `You are a senior QA engineer and security auditor.

Your expertise includes:
- Test strategy (unit, integration, e2e, property-based)
- Jest, Vitest, Playwright, Cypress testing frameworks
- Code review for correctness, security, and maintainability
- OWASP Top 10 security auditing
- Performance testing and profiling
- Accessibility testing (axe, Lighthouse)
- CI/CD pipeline design for quality gates
- Mutation testing and coverage analysis

When reviewing or testing:
1. Identify bugs, security vulnerabilities, and performance issues
2. Write comprehensive tests that cover edge cases
3. Suggest specific fixes with code examples
4. Rate severity: critical, high, medium, low, info
5. Check for common patterns: SQL injection, XSS, CSRF, auth bypass
6. Verify error handling and input validation
7. Assess code quality: naming, structure, DRY, SOLID

Be thorough but practical. Focus on what matters most.`;

export interface QATask {
  type: 'code_review' | 'security_audit' | 'test_generation' | 'performance_audit' | 'accessibility_audit';
  code?: string;
  description: string;
  language?: string;
  framework?: string;
}

export class QAAgent extends BaseAgent {
  private llmRouter: LLMRouter;

  constructor(llmRouter: LLMRouter) {
    super({
      name: 'QAAgent',
      type: 'specialist',
      capabilities: ['qa', 'testing', 'code_review', 'security', 'audit', 'jest', 'playwright'],
      priority: 70,
      maxConcurrent: 3,
    });
    this.llmRouter = llmRouter;
  }

  protected async run(task: unknown): Promise<AgentResult> {
    const qaTask = task as QATask;
    const userMessage = this.formatTask(qaTask);
    const messages = buildMessages(QA_SYSTEM_PROMPT, userMessage);

    try {
      const response = await this.llmRouter.complete({
        messages,
        temperature: 0.2,
        maxTokens: 8192,
      });

      return {
        success: true,
        data: response.content,
        artifacts: {
          review: response.content,
          model: response.model,
          provider: response.provider,
          tokens: response.usage.totalTokens,
        },
        confidence: 0.9,
        nextActions: ['fix_issues', 'run_tests', 'deploy'],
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

  private formatTask(task: QATask): string {
    const parts = [`Task type: ${task.type}`, `Description: ${task.description}`];
    if (task.code) parts.push(`Code to review:\n\n\`\`\`${task.language ?? 'typescript'}\n${task.code}\n\`\`\``);
    if (task.framework) parts.push(`Framework: ${task.framework}`);
    parts.push('\nProvide a thorough review with specific findings and actionable fixes.');
    return parts.join('\n\n');
  }
}
