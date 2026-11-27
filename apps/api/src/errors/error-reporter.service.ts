import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Persists server errors (API 5xx, failed jobs, provider failures) so administrators can
 * inspect them in the admin panel. Structured logs go to stdout (pino) for log shipping.
 */
@Injectable()
export class ErrorReporter {
  private readonly logger = new Logger('ErrorReporter');
  constructor(private readonly prisma: PrismaService) {}

  async report(source: string, error: unknown, context?: Record<string, unknown>, userId?: string): Promise<void> {
    const err = error instanceof Error ? error : new Error(String(error));
    const code = (err as { code?: string }).code ?? err.name ?? 'ERROR';
    try {
      await this.prisma.errorEvent.create({
        data: {
          source,
          code: String(code).slice(0, 100),
          message: err.message.slice(0, 2000),
          stack: err.stack?.slice(0, 8000),
          context: (context ?? {}) as object,
          userId,
        },
      });
    } catch (e) {
      this.logger.error(`Failed to persist error event: ${(e as Error).message}`);
    }
  }
}

@Global()
@Module({ providers: [ErrorReporter], exports: [ErrorReporter] })
export class ErrorsModule {}
