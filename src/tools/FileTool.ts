/**
 * FileTool — File read/write/search operations.
 * Safe file operations for agents.
 */

import { readFile, writeFile, mkdir, readdir, stat, unlink, rename } from 'node:fs/promises';
import { join, resolve, extname, dirname } from 'node:path';
import { Ok, Err, type Result } from '../core/Result.js';
import { getLogger } from '../core/Logger.js';
import type { ToolDefinition, ToolHandler } from './ToolRegistry.js';

const ALLOWED_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs',
  '.json', '.md', '.txt', '.yaml', '.yml', '.toml',
  '.css', '.scss', '.html', '.svg',
  '.py', '.rb', '.go', '.rs', '.java', '.c', '.cpp',
  '.sh', '.bash', '.zsh',
  '.env', '.gitignore', '.dockerignore',
  '.sql', '.graphql',
  '.conf', '.cfg', '.ini',
]);

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

export const FileToolDefinition: ToolDefinition = {
  name: 'file',
  description: 'Read, write, search, and manage files safely.',
  category: 'filesystem',
  parameters: [
    { name: 'operation', type: 'string', description: 'Operation: read, write, delete, list, search', required: true },
    { name: 'path', type: 'string', description: 'File or directory path', required: true },
    { name: 'content', type: 'string', description: 'Content to write (for write operation)', required: false },
    { name: 'pattern', type: 'string', description: 'Search pattern (for search operation)', required: false },
    { name: 'recursive', type: 'boolean', description: 'Recursive operation', required: false, default: false },
  ],
  returns: { type: 'object', description: 'Operation result' },
};

export class FileTool {
  private logger = getLogger('FileTool');
  private basePath: string;

  constructor(basePath: string = process.cwd()) {
    this.basePath = resolve(basePath);
  }

  getDefinition(): ToolDefinition {
    return FileToolDefinition;
  }

  getHandler(): ToolHandler {
    return async (params: Record<string, unknown>) => {
      const operation = params.operation as string;
      const path = params.path as string;
      const content = params.content as string | undefined;
      const pattern = params.pattern as string | undefined;
      const recursive = params.recursive as boolean | undefined;

      switch (operation) {
        case 'read': return this.readFile(path);
        case 'write': return this.writeFile(path, content ?? '');
        case 'delete': return this.deleteFile(path);
        case 'list': return this.listDirectory(path, recursive ?? false);
        case 'search': return this.searchFiles(path, pattern ?? '', recursive ?? false);
        default: return Err(new Error(`Unknown operation: ${operation}`));
      }
    };
  }

  async readFile(filePath: string): Promise<Result<{ content: string; path: string; size: number }, Error>> {
    const safePath = this.sanitizePath(filePath);
    if (!safePath.ok) return safePath as Result<{ content: string; path: string; size: number }, Error>;

    try {
      const stats = await stat(safePath.value);
      if (stats.size > MAX_FILE_SIZE) {
        return Err(new Error(`File too large: ${stats.size} bytes (max ${MAX_FILE_SIZE})`));
      }

      const content = await readFile(safePath.value, 'utf-8');
      this.logger.debug(`Read file: ${filePath} (${content.length} chars)`);
      return Ok({ content, path: filePath, size: stats.size });
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  async writeFile(filePath: string, content: string): Promise<Result<{ path: string; size: number }, Error>> {
    const safePath = this.sanitizePath(filePath);
    if (!safePath.ok) return safePath as Result<{ path: string; size: number }, Error>;

    try {
      await mkdir(dirname(safePath.value), { recursive: true });
      await writeFile(safePath.value, content, 'utf-8');
      this.logger.debug(`Wrote file: ${filePath} (${content.length} chars)`);
      return Ok({ path: filePath, size: content.length });
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  async deleteFile(filePath: string): Promise<Result<{ path: string; deleted: boolean }, Error>> {
    const safePath = this.sanitizePath(filePath);
    if (!safePath.ok) return safePath as Result<{ path: string; deleted: boolean }, Error>;

    try {
      await unlink(safePath.value);
      this.logger.debug(`Deleted file: ${filePath}`);
      return Ok({ path: filePath, deleted: true });
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  async listDirectory(dirPath: string, recursive: boolean): Promise<Result<{ path: string; entries: string[] }, Error>> {
    const safePath = this.sanitizePath(dirPath);
    if (!safePath.ok) return safePath as Result<{ path: string; entries: string[] }, Error>;

    try {
      const entries = await this.listDirRecursive(safePath.value, recursive);
      return Ok({ path: dirPath, entries });
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  async searchFiles(dirPath: string, pattern: string, recursive: boolean): Promise<Result<{ path: string; matches: string[] }, Error>> {
    const safePath = this.sanitizePath(dirPath);
    if (!safePath.ok) return safePath as Result<{ path: string; matches: string[] }, Error>;

    try {
      const entries = await this.listDirRecursive(safePath.value, recursive);
      const matches = entries.filter(e => e.toLowerCase().includes(pattern.toLowerCase()));
      return Ok({ path: dirPath, matches });
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  private sanitizePath(filePath: string): Result<string, Error> {
    const resolved = resolve(this.basePath, filePath);
    if (!resolved.startsWith(this.basePath)) {
      return Err(new Error(`Path traversal detected: ${filePath}`));
    }
    const ext = extname(resolved).toLowerCase();
    if (ext && !ALLOWED_EXTENSIONS.has(ext)) {
      return Err(new Error(`File extension not allowed: ${ext}`));
    }
    return Ok(resolved);
  }

  private async listDirRecursive(dirPath: string, recursive: boolean): Promise<string[]> {
    const entries: string[] = [];
    try {
      const dirents = await readdir(dirPath, { withFileTypes: true });
      for (const dirent of dirents) {
        const fullPath = join(dirPath, dirent.name);
        if (dirent.isDirectory() && recursive) {
          entries.push(...await this.listDirRecursive(fullPath, true));
        } else {
          entries.push(fullPath);
        }
      }
    } catch {
      // Skip inaccessible directories
    }
    return entries;
  }
}
