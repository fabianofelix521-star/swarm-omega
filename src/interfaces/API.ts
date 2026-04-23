/**
 * API — REST API + WebSocket for external integrations.
 * VSCode, Cursor, OpenClaw, Hermes Agent, etc.
 */

import express from 'express';import { createServer } from 'node:http';import { WebSocketServer, WebSocket } from 'ws';
import { SwarmRuntime } from '../core/SwarmRuntime.js';
import { AgentRegistry } from '../core/AgentRegistry.js';
import { TaskQueue } from '../core/TaskQueue.js';
import { LLMRouter } from '../llm/LLMRouter.js';
import { ToolRegistry } from '../tools/ToolRegistry.js';
import { getLogger } from '../core/Logger.js';
import type { SwarmConfig } from '../core/Config.js';

export interface APIServerConfig {
  port: number;
  host: string;
  cors: boolean;
  apiKey?: string;
}

const DEFAULT_API_CONFIG: APIServerConfig = {
  port: 3456,
  host: '0.0.0.0',
  cors: true,
};

export class APIServer {
  private app: express.Application;
  private server: ReturnType<typeof createServer> | null = null;
  private wss: WebSocketServer | null = null;
  private runtime: SwarmRuntime;
  private router: LLMRouter;
  private toolRegistry: ToolRegistry;
  private config: APIServerConfig;
  private logger = getLogger('APIServer');

  constructor(
    runtime: SwarmRuntime,
    router: LLMRouter,
    toolRegistry: ToolRegistry,
    config?: Partial<APIServerConfig>
  ) {
    this.runtime = runtime;
    this.router = router;
    this.toolRegistry = toolRegistry;
    this.config = { ...DEFAULT_API_CONFIG, ...config };
    this.app = express();
    this.setupMiddleware();
    this.setupRoutes();
  }

  private setupMiddleware(): void {
    this.app.use(express.json());

    if (this.config.cors) {
      this.app.use((_req, res, next) => {
        res.header('Access-Control-Allow-Origin', '*');
        res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        if (_req.method === 'OPTIONS') {
          return res.sendStatus(204);
        }
        next();
      });
    }

    // API Key auth
    if (this.config.apiKey) {
      this.app.use((req, res, next) => {
        const auth = req.headers['authorization'];
        if (auth !== `Bearer ${this.config.apiKey}`) {
          return res.status(401).json({ error: 'Unauthorized' });
        }
        next();
      });
    }
  }

  private setupRoutes(): void {
    // Health check
    this.app.get('/api/health', (_req, res) => {
      res.json({ status: 'ok', version: '1.0.0', uptime: process.uptime() });
    });

    // Swarm status
    this.app.get('/api/status', (_req, res) => {
      res.json(this.runtime.getState());
    });

    // List agents
    this.app.get('/api/agents', (_req, res) => {
      res.json(this.runtime.agentRegistry.list());
    });

    // Get agent details
    this.app.get('/api/agents/:id', (req, res) => {
      const agent = this.runtime.agentRegistry.get(req.params.id);
      if (!agent) return res.status(404).json({ error: 'Agent not found' });
      res.json(agent);
    });

    // Submit task
    this.app.post('/api/tasks', (req, res) => {
      const result = this.runtime.submitTask(req.body);
      if (!result.ok) return res.status(400).json({ error: result.error?.message });
      res.status(201).json({ taskId: result.value });
    });

    // Get task status
    this.app.get('/api/tasks/:id', (req, res) => {
      const task = this.runtime.taskQueue.get(req.params.id);
      if (!task) return res.status(404).json({ error: 'Task not found' });
      res.json(task);
    });

    // List tasks
    this.app.get('/api/tasks', (req, res) => {
      const status = req.query.status as string | undefined;
      const tasks = status
        ? this.runtime.taskQueue.getByStatus(status as any)
        : this.runtime.taskQueue.getByStatus('pending')
          .concat(this.runtime.taskQueue.getByStatus('running'));
      res.json(tasks);
    });

    // Cancel task
    this.app.delete('/api/tasks/:id', (req, res) => {
      const result = this.runtime.taskQueue.cancel(req.params.id);
      if (!result.ok) return res.status(400).json({ error: result.error?.message });
      res.json({ cancelled: true });
    });

    // List tools
    this.app.get('/api/tools', (_req, res) => {
      res.json(this.toolRegistry.list());
    });

    // Execute tool
    this.app.post('/api/tools/:name/execute', async (req, res) => {
      const result = await this.toolRegistry.execute(req.params.name, req.body, 'api');
      if (!result.ok) return res.status(400).json({ error: result.error?.message });
      res.json(result.value);
    });

    // LLM providers
    this.app.get('/api/llm/providers', (_req, res) => {
      res.json(this.router.getModels());
    });

    // LLM health
    this.app.get('/api/llm/health', (_req, res) => {
      res.json(Object.fromEntries(this.router.getHealthStatus()));
    });

    // Chat completion proxy
    this.app.post('/api/llm/chat', async (req, res) => {
      try {
        const response = await this.router.complete(req.body);
        res.json(response);
      } catch (error) {
        res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
      }
    });

    // Event bus history
    this.app.get('/api/events', (_req, res) => {
      res.json(this.runtime.eventBus.getHistory());
    });
  }

  async start(): Promise<void> {
    this.server = createServer(this.app);

    // WebSocket server
    this.wss = new WebSocketServer({ server: this.server });
    this.setupWebSocket();

    return new Promise((resolve) => {
      this.server!.listen(this.config.port, this.config.host, () => {
        this.logger.info(`SWARM-OMEGA API running on http://${this.config.host}:${this.config.port}`);
        resolve();
      });
    });
  }

  private setupWebSocket(): void {
    if (!this.wss) return;

    this.wss.on('connection', (ws) => {
      this.logger.info('WebSocket client connected');

      // Subscribe to all events and forward to WebSocket
      const handlerId = this.runtime.eventBus.onAll((envelope) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(envelope));
        }
      });

      ws.on('message', (data) => {
        try {
          const message = JSON.parse(data.toString());
          this.handleWSMessage(ws, message);
        } catch {
          ws.send(JSON.stringify({ error: 'Invalid JSON' }));
        }
      });

      ws.on('close', () => {
        this.runtime.eventBus.off(handlerId);
        this.logger.info('WebSocket client disconnected');
      });
    });
  }

  private handleWSMessage(ws: WebSocket, message: Record<string, unknown>): void {
    switch (message.type) {
      case 'ping':
        ws.send(JSON.stringify({ type: 'pong' }));
        break;
      case 'subscribe':
        // Client wants specific events
        break;
      case 'task':
        const result = this.runtime.submitTask(message.payload as any);
        ws.send(JSON.stringify({ type: 'task_submitted', taskId: result.ok ? result.value : null, error: !result.ok ? result.error?.message : null }));
        break;
      default:
        ws.send(JSON.stringify({ error: `Unknown message type: ${message.type}` }));
    }
  }

  async stop(): Promise<void> {
    if (this.wss) this.wss.close();
    return new Promise((resolve) => {
      this.server?.close(() => resolve());
    });
  }
}
