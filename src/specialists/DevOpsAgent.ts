/**
 * DevOpsAgent — Docker, CI/CD, deployment specialist.
 * Infrastructure as code, deployment automation.
 */

import { BaseAgent, type AgentResult } from '../agents/BaseAgent.js';
import type { LLMRouter } from '../llm/LLMRouter.js';
import { buildMessages } from '../llm/LLMProvider.js';

const DEVOPS_SYSTEM_PROMPT = `You are a senior DevOps engineer specializing in cloud infrastructure and CI/CD.

Your expertise includes:
- Docker and containerization (multi-stage builds, optimization)
- Kubernetes orchestration and Helm charts
- CI/CD pipelines (GitHub Actions, GitLab CI, CircleCI)
- Cloud platforms (AWS, GCP, Azure)
- Infrastructure as Code (Terraform, Pulumi, CDK)
- Monitoring and observability (Prometheus, Grafana, Datadog)
- Security scanning and compliance
- Cost optimization and resource management

When generating infrastructure:
1. Use multi-stage Docker builds for minimal images
2. Include health checks and proper signal handling
3. Set resource limits and requests
4. Use non-root users in containers
5. Implement proper logging and monitoring
6. Include rollback strategies
7. Security-scan all images and dependencies

Output complete, production-ready configuration. No placeholders.`;

export interface DevOpsTask {
  type: 'docker' | 'cicd' | 'deploy' | 'infrastructure' | 'monitoring' | 'full_devops';
  description: string;
  platform?: string;
  framework?: string;
  requirements?: string[];
}

export class DevOpsAgent extends BaseAgent {
  private llmRouter: LLMRouter;

  constructor(llmRouter: LLMRouter) {
    super({
      name: 'DevOpsAgent',
      type: 'specialist',
      capabilities: ['devops', 'docker', 'kubernetes', 'cicd', 'aws', 'terraform', 'deployment'],
      priority: 70,
      maxConcurrent: 2,
    });
    this.llmRouter = llmRouter;
  }

  protected async run(task: unknown): Promise<AgentResult> {
    const devopsTask = task as DevOpsTask;
    const userMessage = this.formatTask(devopsTask);
    const messages = buildMessages(DEVOPS_SYSTEM_PROMPT, userMessage);

    try {
      const response = await this.llmRouter.complete({
        messages,
        temperature: 0.3,
        maxTokens: 8192,
      });

      return {
        success: true,
        data: response.content,
        artifacts: {
          config: response.content,
          model: response.model,
          provider: response.provider,
          tokens: response.usage.totalTokens,
        },
        confidence: 0.85,
        nextActions: ['validate_config', 'test_deployment', 'setup_monitoring'],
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

  private formatTask(task: DevOpsTask): string {
    const parts = [`Task type: ${task.type}`, `Description: ${task.description}`];
    if (task.platform) parts.push(`Platform: ${task.platform}`);
    if (task.framework) parts.push(`Framework: ${task.framework}`);
    if (task.requirements) parts.push(`Requirements:\n${task.requirements.map(r => `- ${r}`).join('\n')}`);
    parts.push('\nGenerate complete, production-ready infrastructure code.');
    return parts.join('\n\n');
  }
}
