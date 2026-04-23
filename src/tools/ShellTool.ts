/**
 * ShellTool — Safe shell command execution.
 * Sandboxed with allowlist and timeout.
 */

import { exec } from 'node:child_process';
import { Ok, Err, type Result } from '../core/Result.js';
import { getLogger } from '../core/Logger.js';
import type { ToolDefinition, ToolHandler } from './ToolRegistry.js';

const ALLOWED_COMMANDS = [
  'git', 'npm', 'npx', 'node', 'pnpm', 'yarn',
  'ls', 'cat', 'pwd', 'echo', 'mkdir', 'cp', 'mv',
  'grep', 'find', 'wc', 'head', 'tail', 'sort',
  'docker', 'curl', 'wget',
];;

const BLOCKED_PATTERNS = [
  /rm\s+-rf\s+\//,  // rm -rf /
  /:\s*\(\)\s*\{/,  // fork bomb
  /dd\s+if=/,       // dd overwrite
  />\s*\/dev\//,     // device write
  /chmod\s+777/,    // insecure permissions
  /sudo/,           // privilege escalation
];

export const ShellToolDefinition: ToolDefinition = {
  name: 'shell',
  description: 'Execute shell commands safely. Only allowlisted commands are permitted.',
  category: 'system',
  parameters: [
    { name: 'command', type: 'string', description: 'The shell command to execute', required: true },
    { name: 'timeout', type: 'number', description: 'Timeout in milliseconds', required: false, default: 30000 },
    { name: 'cwd', type: 'string', description: 'Working directory', required: false },
  ],
  returns: { type: 'object', description: '{ stdout, stderr, exitCode }' },
};

export class ShellTool {
  private logger = getLogger('ShellTool');

  getDefinition(): ToolDefinition {
    return ShellToolDefinition;
  }

  getHandler(): ToolHandler {
    return async (params: Record<string, unknown>) => this.execute(
      params.command as string,
      params.timeout as number | undefined,
      params.cwd as string | undefined
    );
  }

  async execute(command: string, timeout?: number, cwd?: string): Promise<Result<{ stdout: string; stderr: string; exitCode: number }, Error>> {
    // Security check
    const securityCheck = this.validateCommand(command);
    if (!securityCheck.ok) return securityCheck as Result<{ stdout: string; stderr: string; exitCode: number }, Error>;

    const actualTimeout = timeout ?? 30000;

    return new Promise((resolve) => {
      exec(command, {
        timeout: actualTimeout,
        maxBuffer: 1024 * 1024,
        cwd: cwd ?? process.cwd(),
      }, (error, stdout, stderr) => {
        if (error) {
          this.logger.warn(`Shell command failed: ${command} — ${error.message}`);
          resolve(Ok({
            stdout: stdout ?? '',
            stderr: stderr + (error.message ? `\n${error.message}` : ''),
            exitCode: error.code instanceof Number ? error.code as number : 1,
          }));
        } else {
          this.logger.debug(`Shell command succeeded: ${command}`);
          resolve(Ok({ stdout, stderr, exitCode: 0 }));
        }
      });
    });
  }

  private validateCommand(command: string): Result<void, Error> {
    // Check blocked patterns
    for (const pattern of BLOCKED_PATTERNS) {
      if (pattern.test(command)) {
        return Err(new Error(`Command contains blocked pattern: ${pattern.source}`));
      }
    }

    // Extract the base command
    const baseCommand = command.trim().split(/\s+/)[0]?.split('/').pop();
    if (!baseCommand) {
      return Err(new Error('Empty command'));
    }

    // Check allowlist
    if (!ALLOWED_COMMANDS.includes(baseCommand)) {
      return Err(new Error(`Command not in allowlist: ${baseCommand}. Allowed: ${ALLOWED_COMMANDS.join(', ')}`));
    }

    return Ok(undefined);
  }
}
