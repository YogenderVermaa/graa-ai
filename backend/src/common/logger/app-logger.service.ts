import { Injectable } from '@nestjs/common';

@Injectable()
export class AppLogger {
  info(scope: string, message: string, meta?: Record<string, unknown>) {
    const ts = new Date().toISOString();
    if (meta) {
      console.log(`[${ts}] [INFO] [${scope}] ${message}`, JSON.stringify(meta));
    } else {
      console.log(`[${ts}] [INFO] [${scope}] ${message}`);
    }
  }

  warn(scope: string, message: string, meta?: Record<string, unknown>) {
    const ts = new Date().toISOString();
    if (meta) {
      console.warn(`[${ts}] [WARN] [${scope}] ${message}`, JSON.stringify(meta));
    } else {
      console.warn(`[${ts}] [WARN] [${scope}] ${message}`);
    }
  }

  error(scope: string, message: string, err?: unknown) {
    const ts = new Date().toISOString();
    if (err instanceof Error) {
      console.error(`[${ts}] [ERROR] [${scope}] ${message}: ${err.message}`, err.stack);
    } else if (err !== undefined) {
      console.error(`[${ts}] [ERROR] [${scope}] ${message}`, err);
    } else {
      console.error(`[${ts}] [ERROR] [${scope}] ${message}`);
    }
  }
}
