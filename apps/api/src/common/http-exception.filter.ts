import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ErrorReporter } from '../errors/error-reporter.service';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('HTTP');
  constructor(private readonly reporter: ErrorReporter) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request & { id?: string; user?: { id: string } }>();
    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: Record<string, unknown> = { statusCode: status, code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' };

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const r = exception.getResponse();
      if (typeof r === 'object' && r && 'code' in r) body = r as Record<string, unknown>;
      else {
        const message = typeof r === 'string' ? r : (r as { message?: string | string[] }).message ?? exception.message;
        body = { statusCode: status, code: defaultCode(status), message: Array.isArray(message) ? message.join(', ') : message };
      }
    } else if (isPayloadTooLarge(exception)) {
      status = HttpStatus.PAYLOAD_TOO_LARGE;
      body = { statusCode: status, code: 'FILE_TOO_LARGE', message: 'File is too large' };
    }

    if (status >= 500) {
      this.logger.error(exception instanceof Error ? exception.stack : String(exception));
      void this.reporter.report('api', exception, { path: req.url, method: req.method }, req.user?.id);
    }
    res.status(status).json({ ...body, requestId: req.id });
  }
}

function isPayloadTooLarge(e: unknown): boolean {
  return !!e && typeof e === 'object' && (e as { code?: string }).code === 'LIMIT_FILE_SIZE';
}

function defaultCode(status: number): string {
  switch (status) {
    case 400:
      return 'BAD_REQUEST';
    case 401:
      return 'UNAUTHORIZED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 413:
      return 'FILE_TOO_LARGE';
    case 429:
      return 'RATE_LIMITED';
    default:
      return status >= 500 ? 'INTERNAL_ERROR' : 'ERROR';
  }
}
