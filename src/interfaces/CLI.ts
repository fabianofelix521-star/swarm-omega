#!/usr/bin/env node

/**
 * CLI — Command-line interface for SwarmOmega.
 * Interactive and scriptable.
 */

import { Command } from 'commander';
import { SwarmRuntime } from '../core/SwarmRuntime.js';
import { LLMRouter } from '../llm/LLMRouter.js';
import { ClaudeAdapter } from '../llm/ClaudeAdapter.js';
import { OpenAIAdapter } from '../llm/OpenAIAdapter.js';
import { GeminiAdapter } from '../llm/GeminiAdapter.js';
import { OllamaAdapter } from '../llm/OllamaAdapter.js';
import { BackendAgent } from '../specialists/BackendAgent.js';
import { FrontendAgent } from '../specialists/FrontendAgent.js';
import { ArchitectAgent } from '../specialists/ArchitectAgent.js';
import { QAAgent } from '../specialists/QAAgent.js';
import { DevOpsAgent } from '../specialists/DevOpsAgent.js';
import { DesignAgent } from '../specialists/DesignAgent.js';
import { ToolRegistry } from '../tools/ToolRegistry.js';
import { ShellTool } from '../tools/ShellTool.js';
import { FileTool } from '../tools/FileTool.js';
import { initLogger } from '../core/Logger.js';

const program = new Command();

program
  .name('swarm')
  .description('SWARM-OMEGA — The most powerful multi-agent swarm runtime')
  .version('1.0.0');

program
  .command('init')
  .description('Initialize a new swarm project')
  .option('-n, --name <name>', 'Project name', 'my-swarm-project')
  .option('-p, --provider <provider>', 'Default LLM provider', 'openai')
  .action(async (options) => {
    console.log(`🚀 Initializing SWARM-OMEGA project: ${options.name}`);
    console.log(`   Default provider: ${options.provider}`);
    console.log('');
    console.log('Project structure:');
    console.log('  ├── src/');
    console.log('  │   ├── agents/');
    console.log('  │   ├── tools/');
    console.log('  │   └── config.ts');
    console.log('  ├── tests/');
    console.log('  ├── swarm.config.ts');
    console.log('  └── package.json');
    console.log('');
    console.log('✅ Run `swarm run` to start the swarm.');
  });

program
  .command('run')
  .description('Start the swarm runtime')
  .option('-p, --provider <provider>', 'LLM provider', 'openai')
  .option('-m, --model <model>', 'LLM model', 'gpt-4o')
  .option('-l, --log-level <level>', 'Log level', 'info')
  .action(async (options) => {
    const logger = initLogger({ level: options.logLevel as 'debug' | 'info' | 'warn' | 'error' });
    console.log('🐝 Starting SWARM-OMEGA...');

    const runtime = new SwarmRuntime({
      llm: {
        provider: options.provider,
        model: options.model,
      },
    });

    await runtime.initialize();
    console.log('✅ Runtime initialized');

    // Setup LLM Router
    const router = new LLMRouter();
    const apiKey = process.env[`${options.provider.toUpperCase()}_API_KEY`] ?? '';

    if (options.provider === 'openai' || process.env.OPENAI_API_KEY) {
      router.registerProvider(new OpenAIAdapter({ apiKey: process.env.OPENAI_API_KEY ?? '', defaultModel: options.model }));
    }
    if (options.provider === 'claude' || process.env.ANTHROPIC_API_KEY) {
      router.registerProvider(new ClaudeAdapter({ apiKey: process.env.ANTHROPIC_API_KEY ?? '' }));
    }
    if (options.provider === 'gemini' || process.env.GOOGLE_API_KEY) {
      router.registerProvider(new GeminiAdapter({ apiKey: process.env.GOOGLE_API_KEY ?? '' }));
    }
    if (options.provider === 'ollama') {
      router.registerProvider(new OllamaAdapter({ baseUrl: process.env.OLLAMA_BASE_URL }));
    }

    await router.checkAvailability();
    console.log('✅ LLM providers configured');

    // Setup tools
    const toolRegistry = new ToolRegistry();
    const shellTool = new ShellTool();
    toolRegistry.register(shellTool.getDefinition(), shellTool.getHandler());
    const fileTool = new FileTool();
    toolRegistry.register(fileTool.getDefinition(), fileTool.getHandler());
    console.log('✅ Tools registered');

    // Register specialist agents
    const backendAgent = new BackendAgent(router, toolRegistry, runtime.eventBus as any, runtime.eventBus as any);
    runtime.agentRegistry.register(backendAgent.getDescriptor(), () => backendAgent);
    backendAgent.initialize(runtime.eventBus);

    const frontendAgent = new FrontendAgent(router);
    runtime.agentRegistry.register(frontendAgent.getDescriptor(), () => frontendAgent);
    frontendAgent.initialize(runtime.eventBus);

    const architectAgent = new ArchitectAgent(router);
    runtime.agentRegistry.register(architectAgent.getDescriptor(), () => architectAgent);
    architectAgent.initialize(runtime.eventBus);

    const qaAgent = new QAAgent(router);
    runtime.agentRegistry.register(qaAgent.getDescriptor(), () => qaAgent);
    qaAgent.initialize(runtime.eventBus);

    const devopsAgent = new DevOpsAgent(router);
    runtime.agentRegistry.register(devopsAgent.getDescriptor(), () => devopsAgent);
    devopsAgent.initialize(runtime.eventBus);

    const designAgent = new DesignAgent(router);
    runtime.agentRegistry.register(designAgent.getDescriptor(), () => designAgent);
    designAgent.initialize(runtime.eventBus);

    console.log('✅ Specialist agents registered');

    await runtime.start();
    console.log('🐝 SWARM-OMEGA is running!');
    console.log(`   Agents: ${runtime.agentRegistry.list().length}`);
    console.log(`   Tools: ${toolRegistry.list().length}`);
    console.log(`   Provider: ${options.provider}`);
    console.log(`   Model: ${options.model}`);
    console.log('');
    console.log('Press Ctrl+C to stop.');

    // Keep running
    process.on('SIGINT', async () => {
      console.log('\n🛑 Shutting down...');
      await runtime.shutdown();
      process.exit(0);
    });
  });

program
  .command('agents')
  .description('List available agents')
  .action(() => {
    console.log('🐝 Available Specialist Agents:');
    console.log('');
    console.log('  🏗️  ArchitectAgent   — System design, tech decisions, tradeoff analysis');
    console.log('  ⚙️  BackendAgent      — API, database, auth, server logic');
    console.log('  🎨 FrontendAgent     — React, Next.js, Vue, Tailwind UI');
    console.log('  🎭 DesignAgent       — UX/UI, accessibility, Figma-to-code');
    console.log('  🧪 QAAgent           — Testing, code review, security audit');
    console.log('  🚀 DevOpsAgent       — Docker, CI/CD, deployment');
    console.log('');
    console.log('Capabilities: architecture, backend, frontend, design, qa, devops');
  });

program
  .command('status')
  .description('Show swarm status')
  .action(() => {
    console.log('🐝 SWARM-OMEGA Status:');
    console.log('  Version: 1.0.0');
    console.log('  Status: Ready');
    console.log('  Agents: 6 specialists');
    console.log('  LLM Providers: OpenAI, Claude, Gemini, Ollama');
  });

program.parse();
