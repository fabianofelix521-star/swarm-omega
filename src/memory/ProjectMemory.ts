/**
 * ProjectMemory — Long-term project state persistence via SQLite.
 * Stores project context, decisions, and artifacts.
 */

import Database from 'better-sqlite3';
import { Ok, Err, type Result } from '../core/Result.js';
import { getLogger } from '../core/Logger.js';

export interface MemoryEntry {
  id: string;
  key: string;
  value: string;
  category: string;
  tags: string;
  priority: 'hot' | 'warm' | 'cold' | 'dna';
  createdAt: number;
  updatedAt: number;
  accessedAt: number;
  accessCount: number;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  type: string;
  status: string;
  techStack: string;
  createdAt: number;
  updatedAt: number;
}

export interface Decision {
  id: string;
  projectId: string;
  decision: string;
  rationale: string;
  alternatives: string;
  status: string;
  createdAt: number;
}

export class ProjectMemory {
  private db: Database.Database;
  private logger = getLogger('ProjectMemory');

  constructor(dbPath: string) {
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.initialize();
  }

  private initialize(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT DEFAULT '',
        type TEXT DEFAULT 'general',
        status TEXT DEFAULT 'active',
        tech_stack TEXT DEFAULT '{}',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS memory_entries (
        id TEXT PRIMARY KEY,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        category TEXT DEFAULT 'general',
        tags TEXT DEFAULT '[]',
        priority TEXT DEFAULT 'warm',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        accessed_at INTEGER NOT NULL,
        access_count INTEGER DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS decisions (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        decision TEXT NOT NULL,
        rationale TEXT DEFAULT '',
        alternatives TEXT DEFAULT '[]',
        status TEXT DEFAULT 'active',
        created_at INTEGER NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id)
      );

      CREATE INDEX IF NOT EXISTS idx_memory_key ON memory_entries(key);
      CREATE INDEX IF NOT EXISTS idx_memory_category ON memory_entries(category);
      CREATE INDEX IF NOT EXISTS idx_memory_priority ON memory_entries(priority);
      CREATE INDEX IF NOT EXISTS idx_decisions_project ON decisions(project_id);
    `);
    this.logger.info('ProjectMemory database initialized');
  }

  // === Memory Entries ===

  store(entry: Omit<MemoryEntry, 'id' | 'createdAt' | 'updatedAt' | 'accessedAt' | 'accessCount'>): Result<string, Error> {
    const id = `mem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const now = Date.now();
    try {
      this.db.prepare(`
        INSERT INTO memory_entries (id, key, value, category, tags, priority, created_at, updated_at, accessed_at, access_count)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, entry.key, entry.value, entry.category, entry.tags, entry.priority, now, now, now, 0);
      return Ok(id);
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  retrieve(key: string): Result<MemoryEntry | null, Error> {
    try {
      const row = this.db.prepare(`
        SELECT id, key, value, category, tags, priority, created_at, updated_at, accessed_at, access_count
        FROM memory_entries WHERE key = ?
      `).get(key) as Record<string, unknown> | undefined;

      if (!row) return Ok(null);

      // Update access
      this.db.prepare(`
        UPDATE memory_entries SET accessed_at = ?, access_count = access_count + 1 WHERE key = ?
      `).run(Date.now(), key);

      return Ok(this.rowToMemoryEntry(row));
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  search(query: string, category?: string, limit = 20): Result<MemoryEntry[], Error> {
    try {
      const sql = category
        ? `SELECT * FROM memory_entries WHERE (key LIKE ? OR value LIKE ?) AND category = ? ORDER BY accessed_at DESC LIMIT ?`
        : `SELECT * FROM memory_entries WHERE key LIKE ? OR value LIKE ? ORDER BY accessed_at DESC LIMIT ?`;

      const params = category
        ? [`%${query}%`, `%${query}%`, category, limit]
        : [`%${query}%`, `%${query}%`, limit];

      const rows = this.db.prepare(sql).all(...params) as Record<string, unknown>[];
      return Ok(rows.map(r => this.rowToMemoryEntry(r)));
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  delete(key: string): Result<boolean, Error> {
    try {
      const result = this.db.prepare('DELETE FROM memory_entries WHERE key = ?').run(key);
      return Ok(result.changes > 0);
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  // === Projects ===

  createProject(project: Omit<Project, 'createdAt' | 'updatedAt'>): Result<string, Error> {
    const now = Date.now();
    try {
      this.db.prepare(`
        INSERT INTO projects (id, name, description, type, status, tech_stack, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(project.id, project.name, project.description, project.type, project.status, project.techStack, now, now);
      return Ok(project.id);
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  getProject(projectId: string): Result<Project | null, Error> {
    try {
      const row = this.db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as Record<string, unknown> | undefined;
      return Ok(row ? this.rowToProject(row) : null);
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  // === Decisions ===

  recordDecision(decision: Omit<Decision, 'id' | 'createdAt'>): Result<string, Error> {
    const id = `dec_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    try {
      this.db.prepare(`
        INSERT INTO decisions (id, project_id, decision, rationale, alternatives, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(id, decision.projectId, decision.decision, decision.rationale, decision.alternatives, decision.status, Date.now());
      return Ok(id);
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  getDecisions(projectId: string): Result<Decision[], Error> {
    try {
      const rows = this.db.prepare('SELECT * FROM decisions WHERE project_id = ? ORDER BY created_at DESC').all(projectId) as Record<string, unknown>[];
      return Ok(rows.map(r => this.rowToDecision(r)));
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  // === Lifecycle ===

  close(): void {
    this.db.close();
  }

  private rowToMemoryEntry(row: Record<string, unknown>): MemoryEntry {
    return {
      id: row.id as string,
      key: row.key as string,
      value: row.value as string,
      category: row.category as string,
      tags: row.tags as string,
      priority: row.priority as MemoryEntry['priority'],
      createdAt: row.created_at as number,
      updatedAt: row.updated_at as number,
      accessedAt: row.accessed_at as number,
      accessCount: row.access_count as number,
    };
  }

  private rowToProject(row: Record<string, unknown>): Project {
    return {
      id: row.id as string,
      name: row.name as string,
      description: row.description as string,
      type: row.type as string,
      status: row.status as string,
      techStack: row.tech_stack as string,
      createdAt: row.created_at as number,
      updatedAt: row.updated_at as number,
    };
  }

  private rowToDecision(row: Record<string, unknown>): Decision {
    return {
      id: row.id as string,
      projectId: row.project_id as string,
      decision: row.decision as string,
      rationale: row.rationale as string,
      alternatives: row.alternatives as string,
      status: row.status as string,
      createdAt: row.created_at as number,
    };
  }
}
