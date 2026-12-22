export class AppError extends Error {
  constructor(message, statusCode = 500, code = 'INTERNAL_ERROR', details = null) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export const createError = {
  badRequest: (msg, code = 'BAD_REQUEST', details = null) =>
    new AppError(msg, 400, code, details),
  unauthorized: (msg = 'Authentication required', code = 'UNAUTHORIZED') =>
    new AppError(msg, 401, code),
  forbidden: (msg = 'Insufficient permissions', code = 'FORBIDDEN') =>
    new AppError(msg, 403, code),
  notFound: (msg = 'Resource not found', code = 'NOT_FOUND') =>
    new AppError(msg, 404, code),
  conflict: (msg, code = 'CONFLICT') => new AppError(msg, 409, code),
  tooManyRequests: (msg, details = null) =>
    new AppError(msg, 429, 'RATE_LIMITED', details),
};
