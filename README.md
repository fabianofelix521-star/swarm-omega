# 🐝 SWARM-OMEGA

**The most powerful multi-agent swarm runtime for building anything.**

SWARM-OMEGA is a production-grade TypeScript framework that orchestrates AI agent swarms to build systems, stores, games, apps, SaaS, landing pages, and more. It's designed to be compatible with any LLM (Claude, GPT, Gemini, Llama, Mistral) and any development tool (VSCode, Cursor, Windsurf, OpenClaw, Hermes Agent).

## 🚀 What Makes It Different

| Feature | LangGraph | CrewAI | AutoGen | **SWARM-OMEGA** |
|---------|-----------|--------|---------|----------------|
| Multi-LLM Router | ❌ | ❌ | ❌ | ✅ |
| Blackboard Pattern | ❌ | ❌ | ❌ | ✅ |
| Deadlock Detection | ❌ | ❌ | ❌ | ✅ |
| Priority Task Queue | ❌ | ❌ | ❌ | ✅ |
| Result<T, E> Error Handling | ❌ | ❌ | ❌ | ✅ |
| Specialist Agents | ❌ | Basic | ❌ | ✅ 6 Built-in |
| Tool Registry | Basic | Basic | ❌ | ✅ |
| REST API + WebSocket | ❌ | ❌ | ❌ | ✅ |
| CLI Interface | ❌ | ❌ | ❌ | ✅ |
| SQLite Persistence | ❌ | ❌ | ❌ | ✅ |
| Fallback Chain | ❌ | ❌ | ❌ | ✅ |

## 📦 Installation

```bash
npm install swarm-omega
```

## 🏁 Quick Start

```typescript
import { SwarmRuntime, LLMRouter, OpenAIAdapter } from 'swarm-omega';

// 1. Create runtime
const runtime = new SwarmRuntime();
await runtime.initialize();

// 2. Setup LLM router
const router = new LLMRouter();
router.registerProvider(new OpenAIAdapter({ apiKey: process.env.OPENAI_API_KEY! }));

// 3. Submit a task
const taskId = runtime.submitTask({
  type: 'full_backend',
  description: 'Build a REST API for an e-commerce store',
  priority: 'high',
  payload: { framework: 'express', database: 'postgresql' },
  requiredCapabilities: ['backend', 'api', 'database'],
});

// 4. Start processing
await runtime.start();
```

## 🏗️ Architecture

```
┌─────────────────────────────────────────────┐
│                  CLI / API                   │
├─────────────────────────────────────────────┤
│              SwarmRuntime (Core)             │
│  ┌──────────┐ ┌──────────┐ ┌─────────────┐ │
│  │EventBus  │ │TaskQueue │ │AgentRegistry│ │
│  └──────────┘ └──────────┘ └─────────────┘ │
├─────────────────────────────────────────────┤
│           Orchestration Layer                │
│  ┌──────────┐ ┌──────────┐ ┌─────────────┐ │
│  │ Pipeline │ │Parallel  │ │ Delegation  │ │
│  │          │ │ Swarm    │ │ Engine      │ │
│  └──────────┘ └──────────┘ └─────────────┘ │
├─────────────────────────────────────────────┤
│            Specialist Agents                 │
│  ┌──────┐ ┌────────┐ ┌──────┐ ┌─────────┐ │
│  │Arch  │ │Backend │ │Front │ │ Design  │ │
│  │      │ │        │ │      │ │         │ │
│  └──────┘ └────────┘ └──────┘ └─────────┘ │
│  ┌──────┐ ┌────────┐                       │
│  │ QA   │ │DevOps  │                       │
│  │      │ │        │                       │
│  └──────┘ └────────┘                       │
├─────────────────────────────────────────────┤
│              LLM Router                     │
│  ┌───────┐ ┌───────┐ ┌──────┐ ┌────────┐  │
│  │Claude │ │OpenAI │ │Gemini│ │ Ollama │  │
│  └───────┘ └───────┘ └──────┘ └────────┘  │
├─────────────────────────────────────────────┤
│           Memory & Tools                     │
│  ┌──────────┐ ┌────────┐ ┌──────────────┐  │
│  │Project   │ │Convers.│ │ Tool Registry│  │
│  │Memory    │ │Memory  │ │ Shell+File   │  │
│  └──────────┘ └────────┘ └──────────────┘  │
└─────────────────────────────────────────────┘
```

## 🧠 Specialist Agents

| Agent | Capabilities | Best For |
|-------|-------------|----------|
| **ArchitectAgent** | System design, tech selection, scalability | Architecture decisions |
| **BackendAgent** | API, database, auth, server | Backend code |
| **FrontendAgent** | React, Next.js, Vue, Tailwind | UI components |
| **DesignAgent** | UX/UI, accessibility, Figma-to-code | Beautiful interfaces |
| **QAAgent** | Testing, code review, security | Quality assurance |
| **DevOpsAgent** | Docker, CI/CD, deployment | Infrastructure |

## 🔌 LLM Support

```typescript
const router = new LLMRouter();

// Add providers with fallback chain
router.registerProvider(new ClaudeAdapter({ apiKey: '...' }));
router.registerProvider(new OpenAIAdapter({ apiKey: '...' }));
router.registerProvider(new GeminiAdapter({ apiKey: '...' }));
router.registerProvider(new OllamaAdapter({ baseUrl: 'http://localhost:11434' }));

// Automatic routing based on task type
router.complete({
  messages: [{ role: 'user', content: 'Build an API' }],
  taskType: 'code_generation', // Routes to Claude
});
```

## 🛠️ CLI

```bash
# Initialize a project
swarm init --name my-project

# Start the swarm
swarm run --provider openai --model gpt-4o

# List agents
swarm agents

# Check status
swarm status
```

## 🌐 REST API

```bash
# Health check
curl http://localhost:3456/api/health

# Submit a task
curl -X POST http://localhost:3456/api/tasks \
  -H 'Content-Type: application/json' \
  -d '{"type": "full_backend", "description": "Build an API", "priority": "high"}'

# List agents
curl http://localhost:3456/api/agents

# Chat with LLM
curl -X POST http://localhost:3456/api/llm/chat \
  -H 'Content-Type: application/json' \
  -d '{"messages": [{"role": "user", "content": "Hello"}]}'
```

## 🔧 Configuration

```typescript
import { loadConfig } from 'swarm-omega';

const config = loadConfig({
  llm: {
    provider: 'openai',
    model: 'gpt-4o',
    apiKey: process.env.OPENAI_API_KEY,
  },
  agents: {
    maxConcurrent: 10,
    taskTimeout: 300000,
  },
  memory: {
    dbPath: './swarm-omega.db',
  },
  server: {
    port: 3456,
  },
});
```

## 📜 License

MIT
