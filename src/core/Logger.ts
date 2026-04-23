/**
 * Logger — Structured logging with pino.
 * Every module logs through this single point.
 */

import pino from 'pino';

export type LogLevel = 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal';

export interface LoggerConfig {
  level: LogLevel;
  name?: string;
  pretty?: boolean;
}

const DEFAULT_CONFIG: Required<LoggerConfig> = {
  level: 'info',
  name: 'swarm-omega',
  pretty: true,
};

export class Logger {
  private pino: pino.Logger;
  private config: Required<LoggerConfig>;

  constructor(config: LoggerConfig = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.pino = pino({
      name: this.config.name,
      level: this.config.level,
    }, this.config.pretty ? pino.transport({ target: 'pino-pretty' }) : undefined);
  }

  child(module: string): Logger {
    const childPino = this.pino.child({ module });
    const childLogger = new Logger({ level: this.config.level, name: this.config.name, pretty: false });
    childLogger.pino = childPino;
    return childLogger;
  }

  trace(msg: string, ...args: unknown[]): void { this.pino.trace(msg, ...args); }
  debug(msg: string, ...args: unknown[]): void { this.pino.debug(msg, ...args); }
  info(msg: string, ...args: unknown[]): void { this.pino.info(msg, ...args); }
  warn(msg: string, ...args: unknown[]): void { this.pino.warn(msg, ...args); }
  error(msg: string, ...args: unknown[]): void { this.pino.error(msg, ...args); }
  fatal(msg: string, ...args: unknown[]): void { this.pino.fatal(msg, ...args); }

  /** Log with structured data */
  log(level: LogLevel, msg: string, data?: Record<string, unknown>): void {
    this.pino[level](data ?? {}, msg);
  }
}

/** Singleton root logger */
let rootLogger: Logger | null = null;

export function initLogger(config?: LoggerConfig): Logger {
  rootLogger = new Logger(config);
  return rootLogger;
}

export function getLogger(module: string): Logger {
  if (!rootLogger) initLogger();
  return rootLogger!.child(module);
}
