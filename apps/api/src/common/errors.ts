import { HttpException, HttpStatus } from '@nestjs/common';

/** Error with a stable machine-readable code that the apps translate into user messages. */
export class AppError extends HttpException {
  constructor(
    readonly code: string,
    message: string,
    status: number = HttpStatus.BAD_REQUEST,
    readonly details?: unknown,
  ) {
    super({ statusCode: status, code, message, details }, status);
  }
}

export const Errors = {
  unauthorized: (message = 'Authentication required') => new AppError('UNAUTHORIZED', message, HttpStatus.UNAUTHORIZED),
  invalidCredentials: () => new AppError('INVALID_CREDENTIALS', 'E-mail or password is incorrect', HttpStatus.UNAUTHORIZED),
  forbidden: (message = 'You do not have permission to do this') => new AppError('FORBIDDEN', message, HttpStatus.FORBIDDEN),
  blocked: () => new AppError('ACCOUNT_BLOCKED', 'This account has been blocked. Contact support.', HttpStatus.FORBIDDEN),
  emailNotVerified: () => new AppError('EMAIL_NOT_VERIFIED', 'Please verify your e-mail address first', HttpStatus.FORBIDDEN),
  notFound: (what = 'Resource') => new AppError('NOT_FOUND', `${what} not found`, HttpStatus.NOT_FOUND),
  conflict: (code: string, message: string) => new AppError(code, message, HttpStatus.CONFLICT),
  validation: (details: unknown, message = 'Validation failed') => new AppError('VALIDATION_ERROR', message, HttpStatus.BAD_REQUEST, details),
  quota: (code: string, message: string, details?: unknown) => new AppError(code, message, HttpStatus.PAYMENT_REQUIRED, details),
  planRequired: (feature: string, plan = 'PRO') =>
    new AppError('PLAN_REQUIRED', `${feature} requires the ${plan} plan`, HttpStatus.PAYMENT_REQUIRED, { feature, plan }),
  unavailable: (code: string, message: string) => new AppError(code, message, HttpStatus.SERVICE_UNAVAILABLE),
};
